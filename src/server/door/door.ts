import { once } from "node:events";
import { createServer } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { type AddressInfo, connect, type Socket } from "node:net";
import { type Duplex, Readable } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import { VERSION } from "@shared/versions";
import { type Caller, createCaller } from "../../main/commands";
import type { Access, StoredDevice } from "../../main/remote/access";
import { isPrivateAddress } from "../../main/remote/address";
import { sendFile } from "../../main/remote/sendFile";
import { type Admit, openUpstream } from "../../main/remote/upstream";
import { decodeWire, encodeWire, PROTOCOL } from "../../main/wire";
import type { Upgrades } from "../upgrade";
import type { Certificate } from "./certificate";

/** A whole backup fits. */
const MAX_MESSAGE = 64 * 1024 * 1024;
const MAX_BACKLOG = 16 * 1024 * 1024;
const HEARTBEAT = 5000;

interface Dependencies {
	certificate: Certificate;
	access: Access;
	about: { name: string; version: string };
	upgrades: Pick<Upgrades, "view" | "request">;
	/** Only what the server answers. */
	run(channel: string, caller: Caller, args: unknown[], language: "pt" | "en"): Promise<unknown>;
	/** Of the cameras registered now, or opened by the server itself. */
	knows(stream: string): boolean;
	admit: Admit;
	/** Where a recorded file is. Null if it is not in the catalog of that camera. */
	saved(camera: string, file: string): string | null;
	/** `http://` address of the local go2rtc. */
	bridgeUrl(): string;
	webrtcPort: number;
	/** A computer came, left or was paired. */
	changed(): void;
}

const requestSchema = z.object({
	id: z.number(),
	page: z.string().max(64),
	channel: z.string().max(64),
	language: z.enum(["pt", "en"]),
	args: z.array(z.unknown()).max(10),
});
const messageSchema = z.union([
	requestSchema,
	z.object({ gone: z.string().max(64) }),
	// Understood by any PROTOCOL: a server left behind must still be able to update.
	z.strictObject({ upgrade: z.string().regex(VERSION) }),
]);

// go2rtc's socket also accepts other commands. Only what the page of the app sends gets through.
const videoSchema = z.union([
	z.strictObject({ type: z.enum(["mse", "mp4", "hls"]), value: z.string().regex(/^[\w.,-]{0,400}$/) }),
	z.strictObject({ type: z.literal("mjpeg") }),
	z.strictObject({ type: z.literal("webrtc/offer"), value: z.string().max(64 * 1024) }),
	z.strictObject({ type: z.literal("webrtc/candidate"), value: z.string().max(1024) }),
]);
const pairSchema = z.object({ code: z.string().max(32), name: z.string().trim().min(1).max(60) });

/** Where the computers of the user enter. Everything here goes inside TLS, and nothing is answered without a token. */
export function createDoor(deps: Dependencies) {
	/** Everything open now, by computer. */
	const open = new Map<WebSocket, { device: string; control: boolean; alive: boolean }>();
	const connected = (device: string) => [...open.values()].some((entry) => entry.control && entry.device === device);

	const server = createServer({ key: deps.certificate.key, cert: deps.certificate.certificate, minVersion: "TLSv1.3" }, (request, response) => {
		answer(request, response).catch(() => {
			if (!response.headersSent) response.writeHead(400);
			response.end();
		});
	});
	server.maxConnections = 300;
	server.headersTimeout = 10_000;
	server.on("connection", (socket: Socket) => {
		if (!isPrivateAddress(socket.remoteAddress)) socket.destroy();
	});
	server.on("tlsClientError", () => {});
	server.on("error", () => {});

	function authorize({ headers }: IncomingMessage): StoredDevice | null {
		const token = /^Bearer ([\w-]{43})$/.exec(headers.authorization ?? "")?.[1];
		return token ? deps.access.device(token) : null;
	}
	const addressOf = ({ url }: IncomingMessage) => (URL.canParse(url ?? "", "https://servidor") ? new URL(url ?? "", "https://servidor") : null);

	async function answer(request: IncomingMessage, response: ServerResponse) {
		const url = addressOf(request);
		if (request.method === "POST" && url?.pathname === "/parear") {
			let body = "";
			for await (const chunk of request) {
				body += chunk;
				if (body.length > 1024) throw new Error("Pedido grande demais.");
			}
			const { code, name } = pairSchema.parse(JSON.parse(body));
			const token = deps.access.redeem(code, name, request.socket.remoteAddress ?? "");
			if (!token) return void response.writeHead(403).end();
			deps.changed();
			response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ token, ...deps.about, protocol: PROTOCOL }));
			return;
		}
		if ((request.method === "GET" || request.method === "HEAD") && url?.pathname === "/gravacao") {
			if (!authorize(request)) return void response.writeHead(401).end();
			const file = deps.saved(url.searchParams.get("camera") ?? "", url.searchParams.get("arquivo") ?? "");
			if (!file) return void response.writeHead(404).end();
			return sendFile(request, response, file);
		}
		if (request.method === "GET" && url?.pathname === "/trecho") {
			if (!authorize(request)) return void response.writeHead(401).end();
			const stream = url.searchParams.get("src") ?? "";
			if (!deps.knows(stream)) return void response.writeHead(404).end();
			const admission = await deps.admit(stream);
			if (!admission) return void response.writeHead(503).end();
			admission.end();
			const rotate = url.searchParams.get("rotate");
			const query = new URLSearchParams({ src: stream, ...(rotate && /^(90|180|270)$/.test(rotate) && { rotate }) });
			const abort = new AbortController();
			response.once("close", () => abort.abort());
			const video = await fetch(`${deps.bridgeUrl()}/api/stream.mp4?${query}`, { signal: abort.signal, redirect: "error" });
			response.writeHead(video.status, { "Content-Type": "video/mp4" });
			if (!video.body) return void response.end();
			const body = Readable.fromWeb(video.body as import("node:stream/web").ReadableStream);
			body.on("error", () => response.destroy());
			body.pipe(response);
			return;
		}
		response.writeHead(404).end();
	}

	const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
	server.on("upgrade", (request, socket: Duplex, head) => {
		socket.on("error", () => socket.destroy());
		const refuse = (status: number): void => void socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\n\r\n`);
		const url = addressOf(request);
		const device = authorize(request);
		if (!device) return refuse(401);
		const accept = (use: (client: WebSocket) => void, control = false) =>
			sockets.handleUpgrade(request, socket, head, (client) => {
				const entry = { device: device.id, control, alive: true };
				open.set(client, entry);
				client.on("pong", () => {
					entry.alive = true;
				});
				client.on("error", () => client.terminate());
				client.once("close", () => {
					open.delete(client);
					if (control) deps.changed();
				});
				use(client);
				if (control) deps.changed();
			});
		if (url?.pathname === "/controle") return accept(talk, true);
		if (url?.pathname === "/webrtc") return accept(tunnel);
		if (url?.pathname !== "/video") return refuse(404);
		const stream = url.searchParams.get("src") ?? "";
		if (!deps.knows(stream)) return refuse(404);
		accept((client) => watch(client, stream));
	});

	function talk(client: WebSocket) {
		const pages = new Map<string, ReturnType<typeof createCaller>>();
		const prefix = crypto.randomUUID();
		client.send(encodeWire({ hello: { ...deps.about, protocol: PROTOCOL, id: prefix, upgrade: deps.upgrades.view() } }));
		client.on("message", async (data, binary) => {
			if (binary) return;
			let message: z.infer<typeof messageSchema>;
			try {
				message = messageSchema.parse(decodeWire(String(data)));
			} catch {
				return client.close(1008);
			}
			if ("gone" in message) {
				pages.get(message.gone)?.leave();
				pages.delete(message.gone);
				return;
			}
			if ("upgrade" in message) return deps.upgrades.request(message.upgrade);
			const { id, page, channel, args, language } = message;
			let entry = pages.get(page);
			if (!entry) {
				entry = createCaller(`${prefix}/${page}`);
				pages.set(page, entry);
			}
			const reply = await deps.run(channel, entry.caller, args, language).then(
				(result) => ({ id, result: result ?? null }),
				(error: Error) => ({ id, error: error.message }),
			);
			if (client.readyState === WebSocket.OPEN) client.send(encodeWire(reply));
		});
		client.once("close", () => {
			for (const { leave } of pages.values()) leave();
		});
	}

	function watch(client: WebSocket, stream: string) {
		const upstream = openUpstream({
			bridgeUrl: deps.bridgeUrl().replace(/^http/, "ws"),
			stream,
			admit: deps.admit,
			message(data) {
				if (client.bufferedAmount > MAX_BACKLOG) client.terminate();
				else client.send(data);
			},
			close: () => client.close(),
		});
		client.on("message", (data, binary) => {
			if (binary) return;
			try {
				upstream.send(JSON.stringify(videoSchema.parse(JSON.parse(String(data)))));
			} catch {
				client.close(1008);
			}
		});
		client.once("close", upstream.close);
	}

	/** WebRTC by TCP: go2rtc only listens to its own computer. */
	function tunnel(client: WebSocket) {
		const media = connect({ host: "127.0.0.1", port: deps.webrtcPort, noDelay: true });
		media.on("data", (data) => {
			if (client.bufferedAmount > MAX_BACKLOG) client.terminate();
			else client.send(data);
		});
		media.on("error", () => client.close());
		media.on("close", () => client.close());
		client.on("message", (data, binary) => {
			if (binary) media.write(data as Buffer);
		});
		client.once("close", () => media.destroy());
	}

	const heart = setInterval(() => {
		for (const [client, entry] of open) {
			if (!entry.alive) client.terminate();
			entry.alive = false;
			if (client.readyState === WebSocket.OPEN) client.ping();
		}
	}, HEARTBEAT);
	heart.unref();

	return {
		connected,
		async listen(port: number, host = "0.0.0.0"): Promise<number> {
			server.listen(port, host);
			await once(server, "listening");
			return (server.address() as AddressInfo).port;
		},
		/** `except` is the caller that made the change. */
		publish(event: string, except?: string, data?: unknown) {
			for (const [client, { control }] of open) if (control && client.readyState === WebSocket.OPEN) client.send(encodeWire({ event, except, data }));
		},
		/** Tells every computer how the update is going, whatever its version. */
		tellUpgrade() {
			for (const [client, { control }] of open) if (control && client.readyState === WebSocket.OPEN) client.send(encodeWire({ upgrade: deps.upgrades.view() }));
		},
		/** A computer that was removed loses everything it has open. */
		sweep() {
			const known = new Set(deps.access.list().map(({ id }) => id));
			for (const [client, { device }] of open) if (!known.has(device)) client.terminate();
		},
		async close() {
			clearInterval(heart);
			for (const client of open.keys()) client.terminate();
			if (!server.listening) return;
			server.close();
			server.closeAllConnections();
		},
	};
}
export type Door = ReturnType<typeof createDoor>;
