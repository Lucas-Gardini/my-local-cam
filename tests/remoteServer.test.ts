import { once } from "node:events";
import { request } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { createAccess, type StoredDevice } from "../src/main/remote/access";
import { allowedCameras } from "../src/main/remote/shared";
import { createRemoteServer, type RemoteServer } from "../src/main/remote/server";

const cameras = [
	{ id: "sala", name: "Sala", orientation: { rotation: 90 as const, mirrored: true }, lowStreamName: "secret_low", highStreamName: "secret_high" },
	{ id: "porta", name: "Porta", orientation: { rotation: 0 as const, mirrored: false }, lowStreamName: "p_low", highStreamName: "p_high" },
];
let shared: typeof cameras;
let locked: boolean;
let stored: StoredDevice[];
let access: ReturnType<typeof createAccess>;
let server: RemoteServer;
let bridge: WebSocketServer;
let upstream: { url: string; messages: string[]; socket: WebSocket }[];
let port: number;
let folder: string;
let cuts: string[];
/** What go2rtc says first. */
let answer: string;
const hostname = "mylocalcam-aabbcc112233.local";

beforeEach(async () => {
	shared = cameras;
	locked = false;
	stored = [];
	upstream = [];
	cuts = [];
	answer = '{"type":"mse","value":"video/mp4"}';
	folder = mkdtempSync(path.join(tmpdir(), "mlc-remoto-"));
	writeFileSync(path.join(folder, "a.mp4"), "0123456789");
	bridge = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	await once(bridge, "listening");
	bridge.on("connection", (socket, req) => {
		const entry = { url: req.url ?? "", messages: [] as string[], socket };
		upstream.push(entry);
		socket.on("message", (data) => {
			entry.messages.push(String(data));
			socket.send(answer);
			socket.send(Buffer.from([1, 2, 3]));
		});
	});
	access = createAccess({ read: () => stored, write: (d) => void (stored = d), now: Date.now });
	server = createRemoteServer({
		access,
		hostname: () => hostname,
		cameras: (device) => allowedCameras(shared, device),
		layouts: (allowed) => (allowed.length ? [{ id: "l", name: "Casa", tiles: [{ camera: allowed[0].id, x: 0, y: 0, width: 1, height: 1 }] }] : []),
		isLocked: () => locked,
		changed: () => {},
		bridgeUrl: () => `ws://127.0.0.1:${(bridge.address() as AddressInfo).port}`,
		recordings: {
			day: (camera, day) => ({ day, today: day, start: 1, end: 2, now: 2, pieces: [{ file: "a.mp4", from: 1, to: 2, size: 10, video: "avc1", audio: null }], protections: [{ id: "p", camera, from: 1, to: 2 }], recordingFrom: null, oldest: day }),
			find: (camera, file) => (camera === "sala" && file === "a.mp4" ? path.join(folder, file) : null),
			cut: async (camera) => void cuts.push(camera),
			warnings: () => [{ kind: "disk", name: "hd" }, { kind: "camera", name: "Sala", reason: "timeout" }, { kind: "camera", name: "Porta", reason: "timeout" }],
		},
		assets: { "/": { type: "text/html", body: "<p>oi</p>" } },
	});
	port = await server.listen([0], "127.0.0.1");
});
afterEach(async () => {
	await server.close();
	for (const client of bridge.clients) client.terminate();
	bridge.close();
	rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

function call(path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
	return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
		const req = request({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers }, (res) => {
			let body = "";
			res.on("data", (d) => (body += d));
			res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
		});
		req.on("error", reject);
		req.end(options.body);
	});
}
const origin = () => `http://127.0.0.1:${port}`;
const post = (code: string, headers = {}) =>
	call("/api/pair", {
		method: "POST",
		headers: { origin: origin(), "content-type": "application/json", ...headers },
		body: JSON.stringify({ code }),
	});
async function login() {
	const response = await post(access.pair().code);
	return String((response.headers["set-cookie"] as string[])[0]).split(";")[0];
}
function open(path: string, headers: Record<string, string>) {
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers, autoPong: false });
	socket.on("ping", (data) => socket.pong(data));
	return new Promise<WebSocket | number>((resolve) => {
		socket.on("open", () => resolve(socket));
		socket.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
		socket.on("error", () => {});
	});
}
const MSE = '{"type":"mse","value":"avc1.640029,mp4a.40.2"}';

it("não mostra nada a um aparelho sem autorização", async () => {
	const state = await call("/api/state");
	expect(state.status).toBe(401);
	expect(state.body).not.toContain("Sala");
	expect(await open("/ws?camera=sala", { origin: origin() })).toBe(401);
	expect(await open("/ws?camera=sala", { origin: origin(), cookie: "mlc=errado" })).toBe(401);
	expect(upstream).toHaveLength(0);
});

it("aceita o nome mDNS do app e rejeita outros nomes em HTTP e WebSocket", async () => {
	const fixed = `${hostname}:${port}`;
	expect((await call("/", { headers: { host: fixed } })).status).toBe(200);
	expect((await call("/", { headers: { host: `mylocalcam-112233aabbcc.local:${port}` } })).status).toBe(403);
	const code = access.pair().code;
	const external = `external.example:${port}`;
	expect((await post(code, { host: external, origin: `http://${external}` })).status).toBe(403);
	expect((await post(code, { host: fixed, origin: `http://${fixed}` })).status).toBe(204);
	expect(await open("/ws?camera=sala", { host: external, origin: `http://${external}` })).toBe(403);
});

it("autoriza com cookie protegido e lista só id, nome e posição da imagem", async () => {
	const response = await post(access.pair().code);
	expect(response.status).toBe(204);
	const cookie = (response.headers["set-cookie"] as string[])[0];
	expect(cookie).toMatch(/HttpOnly/);
	expect(cookie).toMatch(/SameSite=Strict/);
	const state = await call("/api/state", { headers: { cookie: cookie.split(";")[0] } });
	expect(JSON.parse(state.body)).toEqual({
		locked: false,
		recordings: true,
		control: false,
		warnings: expect.any(Array),
		busy: false,
		direct: false,
		cameras: [
			{ id: "sala", name: "Sala", rotation: 90, mirrored: true },
			{ id: "porta", name: "Porta", rotation: 0, mirrored: false },
		],
		layouts: [{ id: "l", name: "Casa", tiles: [{ camera: "sala", x: 0, y: 0, width: 1, height: 1 }] }],
	});
	expect(state.headers["set-cookie"]).toBeDefined();
});

it("recusa código errado e pedidos vindos de outro site", async () => {
	expect((await post("AAAAAAAA")).status).toBe(403);
	expect((await post(access.pair().code, { origin: "http://evil.example" })).status).toBe(403);
	const cookie = await login();
	expect(await open("/ws?camera=sala", { origin: "http://evil.example", cookie })).toBe(403);
});

it("só repassa ao go2rtc o pedido de vídeo, e em SD por padrão", async () => {
	const cookie = await login();
	const socket = (await open("/ws?camera=sala", { origin: origin(), cookie })) as WebSocket;
	socket.send('{"type":"webrtc/offer","value":"x"}');
	socket.send(MSE);
	const received = await once(socket, "message");
	expect(String(received[0])).toContain("mse");
	expect(upstream[0].url).toBe("/api/ws?src=secret_low");
	expect(upstream[0].messages).toEqual([MSE]);
	expect(server.watching()).toBe(1);
	await open("/ws?camera=sala&quality=high", { origin: origin(), cookie });
	await expect.poll(() => upstream[1]?.url).toBe("/api/ws?src=secret_high");
});

it("não abre uma câmera que não foi liberada", async () => {
	const cookie = await login();
	shared = [cameras[0]];
	expect(await open("/ws?camera=porta", { origin: origin(), cookie })).toBe(404);
	expect(await open("/ws?camera=secret_low", { origin: origin(), cookie })).toBe(404);
	expect(upstream).toHaveLength(0);
});

it("bloquear o app derruba o vídeo e esconde a lista", async () => {
	const cookie = await login();
	const socket = (await open("/ws?camera=sala", { origin: origin(), cookie })) as WebSocket;
	locked = true;
	server.sweep();
	await once(socket, "close");
	expect(server.watching()).toBe(0);
	const state = await call("/api/state", { headers: { cookie } });
	expect(JSON.parse(state.body)).toEqual({ locked: true, cameras: [], control: false, layouts: [], recordings: true, warnings: [], busy: false, direct: false });
	expect(await open("/ws?camera=sala", { origin: origin(), cookie })).toBe(423);
});

it("remover o aparelho ou a câmera encerra a transmissão na hora", async () => {
	const cookie = await login();
	const sala = (await open("/ws?camera=sala", { origin: origin(), cookie })) as WebSocket;
	const porta = (await open("/ws?camera=porta", { origin: origin(), cookie })) as WebSocket;
	shared = [cameras[0]];
	server.sweep();
	await once(porta, "close");
	expect(server.watching()).toBe(1);
	access.revoke(access.list()[0].id);
	server.sweep();
	await once(sala, "close");
});

it("cada aparelho só vê as suas câmeras, e tirar uma encerra o vídeo só dele", async () => {
	const [mine, other] = [await login(), await login()];
	const porta = (await open("/ws?camera=porta", { origin: origin(), cookie: mine })) as WebSocket;
	const sala = (await open("/ws?camera=sala", { origin: origin(), cookie: mine })) as WebSocket;
	const theirs = (await open("/ws?camera=porta", { origin: origin(), cookie: other })) as WebSocket;
	access.change(access.list()[0].id, { cameraIds: ["sala"] });
	server.sweep();
	await once(porta, "close");
	expect([sala.readyState, theirs.readyState]).toEqual([WebSocket.OPEN, WebSocket.OPEN]);
	expect(await open("/ws?camera=porta", { origin: origin(), cookie: mine })).toBe(404);
	const state = JSON.parse((await call("/api/state", { headers: { cookie: mine } })).body);
	expect(state.cameras.map(({ id }: { id: string }) => id)).toEqual(["sala"]);
});

it("desligar fecha a porta e as transmissões", async () => {
	const cookie = await login();
	const socket = (await open("/ws?camera=sala", { origin: origin(), cookie })) as WebSocket;
	const closed = once(socket, "close");
	await server.close();
	await closed;
	await expect(call("/")).rejects.toThrow();
});

it("encerra a transmissão de um aparelho que sumiu da rede", async () => {
	const cookie = await login();
	const alive = (await open("/ws?camera=sala", { origin: origin(), cookie })) as WebSocket;
	const gone = (await open("/ws?camera=porta", { origin: origin(), cookie })) as WebSocket;
	gone.pong = () => {};
	server.heartbeat();
	await once(alive, "ping");
	await new Promise((resolve) => setTimeout(resolve, 50));
	server.heartbeat();
	await once(gone, "close");
	expect(alive.readyState).toBe(WebSocket.OPEN);
});

it("limita quantos aparelhos assistem ao mesmo tempo", async () => {
	const cookies = [];
	for (let i = 0; i < 5; i++) cookies.push(await login());
	for (const cookie of cookies.slice(0, 4))
		expect(await open("/ws?camera=sala", { origin: origin(), cookie })).toBeInstanceOf(WebSocket);
	expect(await open("/ws?camera=sala", { origin: origin(), cookie: cookies[4] })).toBe(503);
});

it("não tem rota de edição nem repassa a API do go2rtc", async () => {
	const cookie = await login();
	expect((await call("/")).status).toBe(200);
	for (const path of ["/api/streams", "/api/ws", "/api/config", "/../package.json", "/api/cameras"])
		expect((await call(path, { headers: { cookie } })).status, path).toBe(404);
	expect((await call("/api/state", { method: "DELETE", headers: { cookie, origin: origin() } })).status).toBe(405);
	expect((await call("/")).headers["content-security-policy"]).toMatch(/default-src 'none'/);
});

it("um pedido malformado não derruba o servidor", async () => {
	const crashed: unknown[] = [];
	const onCrash = (error: unknown) => crashed.push(error);
	process.on("uncaughtException", onCrash);
	try {
		for (const path of ["//", "http://", "/ws?camera=%E0%A4%A"]) {
			const socket = connect(port, "127.0.0.1");
			socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`);
			socket.on("error", () => {});
			socket.resume();
			await Promise.race([once(socket, "close"), new Promise((resolve) => setTimeout(resolve, 300))]);
			socket.destroy();
		}
		expect(crashed).toEqual([]);
		expect((await call("/")).status).toBe(200);
	} finally {
		process.off("uncaughtException", onCrash);
	}
});

const DAY = "/api/gravacoes?camera=sala&dia=2026-12-31";
const FILE = "/gravacao?camera=sala&arquivo=a.mp4";

it("shows what was recorded, by parts, and only closes the current file when asked", async () => {
	const cookie = await login();
	const day = await call(DAY, { headers: { cookie } });
	expect(day.status).toBe(200);
	expect(JSON.parse(day.body).pieces).toEqual([{ file: "a.mp4", from: 1, to: 2, video: "avc1", audio: null }]);
	expect(day.body).not.toContain("protections");
	expect(cuts).toEqual([]);
	await call(`${DAY}&agora=1`, { headers: { cookie } });
	expect(cuts).toEqual(["sala"]);
	const part = await call(FILE, { headers: { cookie, range: "bytes=2-4" } });
	expect([part.status, part.body, part.headers["content-range"], part.headers["x-frame-options"]]).toEqual([206, "234", "bytes 2-4/10", "DENY"]);
	expect((await call("/gravacao?camera=sala&arquivo=..%2Fsegredo", { headers: { cookie } })).status).toBe(404);
	expect((await call("/api/gravacoes?camera=sala&dia=hoje", { headers: { cookie } })).status).toBe(400);
	expect((await call(FILE, { method: "POST", headers: { cookie } })).status).toBe(405);
});

it("keeps the recordings from who may not see them", async () => {
	expect((await call(DAY)).status).toBe(401);
	expect((await call(FILE)).status).toBe(401);
	const cookie = await login();
	shared = [cameras[1]];
	expect((await call(DAY, { headers: { cookie } })).status).toBe(404);
	expect((await call(FILE, { headers: { cookie } })).status).toBe(404);
	shared = cameras;
	access.change(stored[0].id, { recordings: false });
	expect((await call(DAY, { headers: { cookie } })).status).toBe(403);
	expect((await call(FILE, { headers: { cookie } })).status).toBe(403);
	expect(JSON.parse((await call("/api/state", { headers: { cookie } })).body)).toMatchObject({ recordings: false, warnings: [], busy: false });
	access.change(stored[0].id, { recordings: true });
	locked = true;
	expect((await call(FILE, { headers: { cookie } })).status).toBe(423);
});

it("warns only about the cameras of that device", async () => {
	const cookie = await login();
	shared = [cameras[0]];
	const state = JSON.parse((await call("/api/state", { headers: { cookie } })).body);
	expect(state.recordings).toBe(true);
	expect(state.warnings).toEqual([{ kind: "disk", name: "hd" }, { kind: "camera", name: "Sala", reason: "timeout" }]);
});

it("ends a recording being watched when the permission is taken away", async () => {
	writeFileSync(path.join(folder, "a.mp4"), Buffer.alloc(30_000_000));
	const cookie = await login();
	const ended = new Promise<string>((resolve) => {
		request({ host: "127.0.0.1", port, path: FILE, headers: { cookie } }, (response) => {
			response.once("error", () => resolve("cut"));
			response.once("end", () => resolve("whole"));
			response.once("readable", () => {
				expect(server.isWatching(stored[0].id)).toBe(true);
				access.change(stored[0].id, { recordings: false });
				server.sweep();
				response.resume();
			});
		}).end();
	});
	expect(await ended).toBe("cut");
	expect(server.isWatching(stored[0].id)).toBe(false);
});

it("does not take the cookie of who comes from the internet, and keeps its own rules", async () => {
	const cookie = await login();
	expect((await call("/api/state", { headers: { cookie: `__Host-${cookie}` } })).status).toBe(401);
	const { headers } = await call("/api/state", { headers: { cookie } });
	expect((headers["set-cookie"] as string[])[0]).toMatch(/^mlc=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
});

it("asks for the video by itself when the address already says the formats", async () => {
	const cookie = await login();
	const formats = encodeURIComponent("avc1.640029,mp4a.40.2");
	for (let times = 1; times <= 2; times++) {
		const socket = (await open(`/ws?camera=sala&formats=${formats}`, { origin: origin(), cookie })) as WebSocket;
		expect(String((await once(socket, "message"))[0])).toContain("mse");
		expect(upstream).toHaveLength(times);
		expect(upstream[times - 1].messages).toEqual([MSE]);
		socket.close();
		await once(socket, "close");
	}
	for (const wrong of ["", "a%22b", "x".repeat(401)]) expect(await open(`/ws?camera=sala&formats=${wrong}`, { origin: origin(), cookie })).toBe(400);
	expect(upstream).toHaveLength(2);
});
it("of a failure, a device only learns the cause, and nothing that go2rtc says beyond it", async () => {
	const cookie = await login();
	for (const [said, heard] of [
		['{"type":"error","value":"mse: streams: dial tcp 192.168.0.9:554: i/o timeout"}', '{"type":"error","value":"mse: timeout"}'],
		['{"type":"webrtc/candidate","value":"192.168.0.9"}', null],
		["dial tcp 192.168.0.9", null],
	]) {
		answer = said as string;
		const socket = (await open("/ws?camera=sala", { cookie, origin: origin() })) as WebSocket;
		const messages: string[] = [];
		socket.on("message", (data, binary) => messages.push(binary ? "video" : String(data)));
		socket.send(MSE);
		await expect.poll(() => messages).toEqual(heard ? [heard, "video"] : ["video"]);
		socket.close();
	}
});
