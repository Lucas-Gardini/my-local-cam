import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttp, type IncomingMessage } from "node:http";
import { request as secureRequest } from "node:https";
import { createServer as createTcp, type Socket } from "node:net";
import { type RawData, WebSocket, WebSocketServer } from "ws";
import { GO2RTC_HOST, GO2RTC_PORT, WEBRTC_PORT } from "../bridge/go2rtcConfig";
import { connection, type Link, type Target } from "./link";

const MAX_BACKLOG = 16 * 1024 * 1024;
const KEY_HEADER = "x-mylocalcam";
/** What a clip and a recording ask for, and where it is in the server. */
const FILES: Record<string, string> = { "/api/stream.mp4": "/trecho", "/gravacao": "/gravacao" };
const PASSED = ["content-type", "content-length", "content-range", "accept-ranges"];
/** Of this run: another program cannot ask for the video by the plain address. The pages get it from the main process. */
export const tunnelKey = randomBytes(24).toString("base64url");
export const tunnelHeaders = { [KEY_HEADER]: tunnelKey };

/**
 * Takes the place of go2rtc in this computer, so the pages open the video exactly the same way. It only
 * carries video: nothing here can change the server.
 */
export async function openTunnel(link: Link, target: Target, ports = { api: GO2RTC_PORT, webrtc: WEBRTC_PORT }) {
	const open = new Set<{ destroy(): void }>();
	function keep(closing: { once(event: "close", run: () => void): unknown }, destroy: () => void) {
		const entry = { destroy };
		open.add(entry);
		closing.once("close", () => open.delete(entry));
	}
	/** Both ends live and die together. */
	function join(near: WebSocket, far: WebSocket) {
		const waiting: [RawData, boolean][] = [];
		near.on("message", (data, binary) => {
			if (far.readyState === WebSocket.OPEN) far.send(data, { binary });
			else waiting.push([data, binary]);
		});
		far.on("open", () => {
			for (const [data, binary] of waiting) far.send(data, { binary });
		});
		far.on("message", (data, binary) => {
			if (near.bufferedAmount > MAX_BACKLOG) near.terminate();
			else near.send(data, { binary });
		});
		for (const [one, other] of [[near, far], [far, near]]) {
			one.on("error", () => {});
			one.once("close", () => other.terminate());
		}
		keep(near, () => near.terminate());
	}

	const http = createHttp((request, response) => {
		const url = new URL(request.url ?? "", "http://local");
		const place = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : null;
		if (request.method !== "GET" || !place || request.headers[KEY_HEADER] !== tunnelKey)
			return void response.writeHead(403).end();
		const secured = connection(target);
		const far = secureRequest(
			{ host: target.address, port: target.port, path: `${place}${url.search}`, ...secured, headers: { ...secured.headers, ...(request.headers.range && { Range: request.headers.range }) } },
			(video) => {
				response.writeHead(video.statusCode ?? 502, Object.fromEntries(PASSED.flatMap((name) => (video.headers[name] ? [[name, video.headers[name]]] : []))));
				video.on("error", () => response.destroy());
				video.pipe(response);
			},
		);
		far.on("error", () => response.destroy());
		far.end();
		response.once("close", () => far.destroy());
		keep(response, () => response.destroy());
	});
	const sockets = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
	http.on("upgrade", (request: IncomingMessage, socket: Socket, head) => {
		socket.on("error", () => socket.destroy());
		const url = new URL(request.url ?? "", "http://local");
		// A page of the internet, open in a browser of this computer, always says where it came from.
		if (url.pathname !== "/api/ws" || request.headers.origin !== `http://${GO2RTC_HOST}:${ports.api}`) return void socket.destroy();
		sockets.handleUpgrade(request, socket, head, (near) => join(near, link.open(`/video?src=${encodeURIComponent(url.searchParams.get("src") ?? "")}`)));
	});

	const media = createTcp({ noDelay: true }, (near) => {
		const far = link.open("/webrtc");
		const waiting: Buffer[] = [];
		near.on("data", (data) => {
			if (far.readyState === WebSocket.OPEN) far.send(data);
			else waiting.push(data);
		});
		far.on("open", () => {
			for (const data of waiting) far.send(data);
		});
		far.on("message", (data) => near.write(data as Buffer));
		far.on("error", () => {});
		near.on("error", () => near.destroy());
		far.once("close", () => near.destroy());
		near.once("close", () => far.terminate());
		keep(near, () => near.destroy());
	});

	async function close() {
		for (const { destroy } of [...open]) destroy();
		http.closeAllConnections();
		await Promise.all([http, media].map((server) => server.listening && new Promise((resolve) => server.close(resolve))));
	}
	try {
		http.listen({ host: GO2RTC_HOST, port: ports.api, exclusive: true });
		await once(http, "listening");
		media.listen({ host: GO2RTC_HOST, port: ports.webrtc, exclusive: true });
		await once(media, "listening");
	} catch (error) {
		await close();
		throw error;
	}
	return {
		/** The connection fell: what was open will not come back by itself. */
		drop() {
			for (const { destroy } of [...open]) destroy();
		},
		close,
	};
}
export type Tunnel = Awaited<ReturnType<typeof openTunnel>>;
