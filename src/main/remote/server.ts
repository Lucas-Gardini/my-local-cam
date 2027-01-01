import { t } from "@shared/i18n";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import type { Orientation } from "@shared/orientation";
import type { RecordingWarning } from "@shared/recordingWarnings";
import type { SavedDay } from "@shared/savedRecordings";
import type { Access, StoredDevice } from "./access";
import { isPrivateAddress } from "./address";
import { sendFile } from "./sendFile";
import type { RemoteLayout } from "./shared";
import { type Admit, openUpstream } from "./upstream";
import { createHeaderRepair } from "./videoHeader";

const COOKIE = "mlc";
const MAX_WATCHERS = 4;
const MAX_STREAMS_PER_DEVICE = 9;
const MAX_REQUESTS = 4;
const MAX_BACKLOG = 8 * 1024 * 1024;
/** A video asks for a few parts at a time, and leaves the old ones behind when it moves. */
const MAX_FILES_PER_DEVICE = 12;
/** A paused video goes on holding its connection. One that vanished would too. */
const FILE_SILENCE = 5 * 60_000;
const PORT_BUSY = "EADDRINUSE";

interface SharedCamera {
	id: string;
	name: string;
	orientation: Orientation;
	lowStreamName: string;
	highStreamName: string;
}
export interface Recordings {
	day(camera: string, day: string): SavedDay;
	/** Null for anything that is not in the catalog of that camera. */
	find(camera: string, file: string): string | null;
	/** Closes the file being recorded, so what has just happened can be seen. */
	cut(camera: string): Promise<void>;
	warnings(): RecordingWarning[];
}
interface Dependencies {
	access: Access;
	/** Only the cameras the user chose to share with this device. */
	cameras(device: StoredDevice): SharedCamera[];
	layouts(allowed: SharedCamera[]): RemoteLayout[];
	isLocked(): boolean;
	changed(): void;
	bridgeUrl(): string;
	hostname?(): string | null;
	admit?: Admit;
	recordings?: Recordings;
	assets: Record<string, { type: string; body: string | Buffer }>;
}
interface Stream {
	deviceId: string;
	cameraId: string;
	client: WebSocket;
	alive: boolean;
	close(): void;
}

// go2rtc's socket also accepts WebRTC offers and other commands. Only these two get through.
const requestSchema = z.union([
	z.strictObject({ type: z.literal("mse"), value: z.string().regex(/^[\w.,-]{1,400}$/) }),
	z.strictObject({ type: z.literal("mjpeg") }),
]);

export const HEADERS = {
	"Cache-Control": "no-store",
	"Content-Security-Policy":
		"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
};

function deviceName(agent = ""): string {
	if (/TV|Tizen|Web0S|BRAVIA|CrKey/i.test(agent)) return "TV";
	if (/iPhone/.test(agent)) return "iPhone";
	if (/iPad/.test(agent)) return "iPad";
	if (/Android/.test(agent)) return "Android";
	if (/Windows/.test(agent)) return "Windows";
	if (/Macintosh/.test(agent)) return "Mac";
	if (/Linux/.test(agent)) return "Linux";
	return t("Aparelho");
}
const tokenOf = (request: IncomingMessage) =>
	new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(request.headers.cookie ?? "")?.[1] ?? "";
const sameOrigin = (request: IncomingMessage) =>
	!!request.headers.host && request.headers.origin === `http://${request.headers.host}`;

async function readBody(request: IncomingMessage) {
	let body = "";
	for await (const chunk of request) {
		body += chunk;
		if (body.length > 1024) throw new Error(t("Pedido grande demais."));
	}
	return body;
}

/**
 * View-only access for other devices. This is the only thing the app ever exposes to the network:
 * it serves a fixed page, the names of the shared cameras and layouts and the video, relayed from go2rtc.
 */
export function createRemoteServer(deps: Dependencies) {
	const streams = new Set<Stream>();
	/** Recorded files on their way to a device. */
	const files = new Set<{ deviceId: string; cameraId: string; response: ServerResponse }>();
	function expectedHost(request: IncomingMessage): boolean {
		const host = request.headers.host?.toLowerCase();
		const port = request.socket.localPort;
		const address = request.socket.localAddress?.replace(/^::ffff:/i, "");
		const hostname = deps.hostname?.();
		return (!!address && host === `${address}:${port}`) ||
			(address === "127.0.0.1" && host === `localhost:${port}`) ||
			(!!hostname && (host === `${hostname}:${port}` || host === `${hostname}.:${port}`));
	}
	const watchers = () => new Set([...streams].map((stream) => stream.deviceId));

	function authorize(request: IncomingMessage) {
		const token = tokenOf(request);
		const device = token ? deps.access.device(token) : null;
		return device && { device, token };
	}
	const cookie = (token: string) =>
		`${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${30 * 24 * 60 * 60}`;

	/** The answer never says where a file is, and nothing here changes the cameras or the recordings. */
	async function replay(request: IncomingMessage, response: ServerResponse, recordings: Recordings, send: (status: number, body?: string, headers?: object) => void) {
		if (request.method !== "GET") return send(405);
		const session = authorize(request);
		if (!session) return send(401);
		if (deps.isLocked()) return send(423);
		if (session.device.recordings === false) return send(403);
		const { pathname, searchParams } = new URL(request.url ?? "", "http://local");
		const camera = deps.cameras(session.device).find(({ id }) => id === searchParams.get("camera"));
		if (!camera) return send(404);
		if (pathname === "/gravacao") {
			const file = recordings.find(camera.id, searchParams.get("arquivo") ?? "");
			if (!file) return send(404);
			const entry = { deviceId: session.device.id, cameraId: camera.id, response };
			if ([...files].filter(({ deviceId }) => deviceId === entry.deviceId).length >= MAX_FILES_PER_DEVICE) return send(503);
			files.add(entry);
			response.setTimeout(FILE_SILENCE, () => response.destroy());
			try {
				await sendFile(request, response, file, HEADERS);
			} finally {
				files.delete(entry);
			}
			return;
		}
		const day = z.string().regex(/^20\d\d-\d\d-\d\d$/).parse(searchParams.get("dia"));
		if (searchParams.get("agora") === "1") await recordings.cut(camera.id);
		const { today, start, end, now, pieces, recordingFrom, oldest } = recordings.day(camera.id, day);
		const shown = pieces.map(({ file, from, to, video, audio }) => ({ file, from, to, video, audio }));
		return send(200, JSON.stringify({ day, today, start, end, now, pieces: shown, recordingFrom, oldest }), { "Content-Type": "application/json" });
	}

	async function handle(request: IncomingMessage, response: ServerResponse) {
		const send = (status: number, body: string | Buffer = "", headers = {}) =>
			response.writeHead(status, { ...HEADERS, ...headers }).end(body);
		if (!expectedHost(request)) return send(403);
		const path = (request.url ?? "").split("?")[0];
		if (path === "/api/pair") {
			if (request.method !== "POST") return send(405);
			if (!sameOrigin(request)) return send(403);
			const { code } = z.object({ code: z.string().max(32) }).parse(JSON.parse(await readBody(request)));
			const token = deps.access.redeem(
				code,
				deviceName(request.headers["user-agent"]),
				request.socket.remoteAddress ?? "",
			);
			if (!token) return send(403);
			deps.changed();
			return send(204, "", { "Set-Cookie": cookie(token) });
		}
		if (deps.recordings && (path === "/api/gravacoes" || path === "/gravacao")) return replay(request, response, deps.recordings, send);
		const asset = Object.hasOwn(deps.assets, path) ? deps.assets[path] : undefined;
		if (path !== "/api/state" && !asset) return send(404);
		if (request.method !== "GET") return send(405);
		if (asset) return send(200, asset.body, { "Content-Type": asset.type });
		const session = authorize(request);
		if (!session) return send(401);
		const locked = deps.isLocked();
		const allowed = locked ? [] : deps.cameras(session.device);
		const cameras = allowed.map(({ id, name, orientation }) => ({ id, name, ...orientation }));
		const recordings = !!deps.recordings && session.device.recordings !== false;
		const names = new Set(allowed.map(({ name }) => name));
		const warnings = recordings && !locked ? deps.recordings?.warnings().filter((warning) => warning.kind !== "camera" || names.has(warning.name)) : [];
		return send(200, JSON.stringify({ locked, cameras, layouts: deps.layouts(allowed), recordings, warnings }), {
			"Content-Type": "application/json",
			"Set-Cookie": cookie(session.token),
		});
	}

	const server = createServer((request, response) => {
		handle(request, response).catch(() => {
			if (!response.headersSent) response.writeHead(400, HEADERS);
			response.end();
		});
	});
	server.maxConnections = 100;
	server.headersTimeout = 10_000;
	server.requestTimeout = 10_000;
	// A port forwarded in the router by mistake must not open the cameras to the internet.
	server.on("connection", (socket) => {
		if (!isPrivateAddress(socket.remoteAddress)) socket.destroy();
	});

	server.on("error", () => {}); // listen() reports its own failures

	const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
	server.on("upgrade", (request, socket: Duplex, head) => {
		socket.on("error", () => socket.destroy());
		const refuse = (status: number): void => {
			socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\n\r\n`);
		};
		// Anyone in the network can get here: a bad address must not throw.
		if (!URL.canParse(request.url ?? "", "http://local")) return refuse(400);
		const { pathname, searchParams } = new URL(request.url ?? "", "http://local");
		if (pathname !== "/ws") return refuse(404);
		if (!expectedHost(request) || !sameOrigin(request)) return refuse(403);
		const session = authorize(request);
		if (!session) return refuse(401);
		if (deps.isLocked()) return refuse(423);
		const camera = deps.cameras(session.device).find((entry) => entry.id === searchParams.get("camera"));
		if (!camera) return refuse(404);
		const active = watchers();
		const own = [...streams].filter((stream) => stream.deviceId === session.device.id).length;
		if ((!active.has(session.device.id) && active.size >= MAX_WATCHERS) || own >= MAX_STREAMS_PER_DEVICE)
			return refuse(503);
		const source = searchParams.get("quality") === "high" ? camera.highStreamName : camera.lowStreamName;
		sockets.handleUpgrade(request, socket, head, (client) => relay(client, session.device.id, camera.id, source));
	});

	function relay(client: WebSocket, deviceId: string, cameraId: string, source: string) {
		let requests = 0;
		const stream: Stream = {
			deviceId,
			cameraId,
			client,
			alive: true,
			close() {
				if (!streams.delete(stream)) return;
				client.terminate();
				upstream.close();
				deps.changed();
			},
		};
		streams.add(stream);
		client.on("pong", () => {
			stream.alive = true;
		});
		client.on("message", (data, binary) => {
			if (binary || requests >= MAX_REQUESTS) return;
			let text: string;
			try {
				text = JSON.stringify(requestSchema.parse(JSON.parse(String(data))));
			} catch {
				return;
			}
			requests++;
			upstream.send(text);
		});
		const repair = createHeaderRepair();
		const upstream = openUpstream({
			bridgeUrl: deps.bridgeUrl(),
			stream: source,
			admit: deps.admit,
			message(data) {
				// A device that can't keep up would pile the video up in memory.
				if (client.bufferedAmount > MAX_BACKLOG) stream.close();
				else for (const part of repair(data)) client.send(part);
			},
			close: stream.close,
		});
		client.on("close", stream.close);
		client.on("error", stream.close);
		deps.changed();
	}

	return {
		/** Tries each port in order and returns the one in use. */
		async listen(ports: number[], host = "0.0.0.0"): Promise<number> {
			for (const port of ports) {
				try {
					await new Promise<void>((resolve, reject) => {
						server.once("error", reject);
						server.listen(port, host, () => {
							server.off("error", reject);
							resolve();
						});
					});
					return (server.address() as AddressInfo).port;
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code !== PORT_BUSY) throw error;
				}
			}
			throw new Error(t("Nenhuma porta disponível."));
		},
		/** Devices watching right now. */
		watching: () => watchers().size,
		isWatching: (deviceId: string) => watchers().has(deviceId) || [...files].some((file) => file.deviceId === deviceId),
		/** Ends the video of anyone who lost access, and renews who is still watching. */
		sweep() {
			for (const id of watchers()) deps.access.touch(id);
			const allowed = new Map(
				deps.isLocked()
					? []
					: deps.access.list().map((device) => [device.id, new Set(deps.cameras(device).map(({ id }) => id))]),
			);
			for (const stream of [...streams])
				if (!allowed.get(stream.deviceId)?.has(stream.cameraId)) stream.close();
			const denied = new Set(deps.access.list().filter(({ recordings }) => recordings === false).map(({ id }) => id));
			for (const file of [...files])
				if (denied.has(file.deviceId) || !allowed.get(file.deviceId)?.has(file.cameraId)) {
					files.delete(file);
					file.response.destroy();
				}
		},
		/** A device that vanished from the network never closes its connection. Call it every few seconds. */
		heartbeat() {
			for (const stream of [...streams]) {
				if (!stream.alive) {
					stream.close();
					continue;
				}
				stream.alive = false;
				stream.client.ping();
			}
		},
		async close() {
			for (const stream of [...streams]) stream.close();
			if (!server.listening) return;
			await new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			});
		},
	};
}
export type RemoteServer = ReturnType<typeof createRemoteServer>;
