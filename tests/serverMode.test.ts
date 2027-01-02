import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttp, request } from "node:http";
import { createServer as createHttps } from "node:https";
import { type AddressInfo, connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { encodePairing } from "@shared/pairingCode";
import type { LinkState } from "@shared/server.types";
import { type Caller, createCaller } from "../src/main/commands";
import { createAccess, type StoredDevice } from "../src/main/remote/access";
import { createLink, type Link, type Target } from "../src/main/serverMode/link";
import { pairWith } from "../src/main/serverMode/pair";
import { saveFiles } from "../src/main/downloads/save";
import { openTunnel, type Tunnel, tunnelHeaders } from "../src/main/serverMode/tunnel";
import { type Certificate, openCertificate } from "../src/server/door/certificate";
import type { ServerUpgrade } from "@shared/server.types";
import { createDoor, type Door } from "../src/server/door/door";
import { createGate } from "../src/server/recording/gate";
import { createAdmission } from "../src/server/viewing";
import { freePort } from "./support/ports";

let folder: string;
let certificate: Certificate;
let door: Door;
let port: number;
let computers: StoredDevice[];
let access: ReturnType<typeof createAccess>;
let run: ReturnType<typeof vi.fn>;
let bridge: ReturnType<typeof createHttp>;
/** What go2rtc answers to the first message of a video. */
let answer: string;
let heard: { url: string; messages: string[] }[];
let media: Server;
let link: Link | null;
let tunnel: Tunnel | null;
const gate = () => createGate();
let locks: ReturnType<typeof createGate>;
let upgrade: ServerUpgrade;
let asked: string[];

const page = createCaller("7").caller;
const portOf = (server: { address(): unknown }) => (server.address() as AddressInfo).port;

async function openDoor(at = 0) {
	door = createDoor({
		certificate,
		access,
		about: { name: "teste", version: "0.0.0" },
		upgrades: { view: () => upgrade, request: (version) => void asked.push(version) },
		run: (...args) => run(...args),
		knows: (stream) => stream.startsWith("camera_"),
		saved: (camera, file) => (camera === "a" && file === "1.mp4" ? path.join(folder, "1.mp4") : null),
		admit: createAdmission(locks, () => "aparelho"),
		bridgeUrl: () => `http://127.0.0.1:${portOf(bridge)}`,
		webrtcPort: portOf(media),
		changed: () => {},
	});
	port = await door.listen(at, "127.0.0.1");
}
beforeEach(async () => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-modo-"));
	certificate = openCertificate(folder);
	computers = [];
	heard = [];
	answer = '{"type":"mse","value":"video/mp4"}';
	link = tunnel = null;
	upgrade = { enabled: true, progress: null };
	asked = [];
	locks = gate();
	run = vi.fn(async (channel: string, _caller: Caller, args: unknown[]) => ({ channel, args }));
	access = createAccess({ read: () => computers, write: (next) => void (computers = next), now: Date.now, validity: Number.POSITIVE_INFINITY });
	bridge = createHttp((asked, response) => response.end(`vídeo ${asked.url}`));
	const sockets = new WebSocketServer({ server: bridge });
	sockets.on("connection", (socket, asked) => {
		const entry = { url: asked.url ?? "", messages: [] as string[] };
		heard.push(entry);
		socket.on("message", (data) => {
			entry.messages.push(String(data));
			socket.send(answer);
			socket.send(Buffer.from([1, 2, 3]));
		});
	});
	bridge.listen(0, "127.0.0.1");
	media = createServer((socket) => socket.pipe(socket)).listen(0, "127.0.0.1");
	await Promise.all([once(bridge, "listening"), once(media, "listening")]);
	await openDoor();
});
afterEach(async () => {
	link?.close();
	await tunnel?.close();
	await door.close();
	bridge.closeAllConnections();
	bridge.close();
	media.close();
	rmSync(folder, { recursive: true });
});

const codeNow = (fingerprint = certificate.fingerprint) => encodePairing({ address: "127.0.0.1", port, fingerprint, secret: access.pair().code });
function connected(target: Target, extra: Partial<Parameters<typeof createLink>[0]> = {}) {
	const states: LinkState[] = [];
	const events: unknown[][] = [];
	link = createLink({ target, event: (...event) => events.push(event), changed: (state) => states.push(state), delays: [20], ...extra });
	return { link, states, events };
}
/** Until the server or go2rtc ends it, or the first messages arrive. */
async function watch(url: string, headers: Record<string, string>, send = '{"type":"mse","value":"avc1"}') {
	const socket = new WebSocket(url, { headers });
	const got: string[] = [];
	socket.on("message", (data, binary) => got.push(binary ? `bytes ${(data as Buffer).length}` : String(data)));
	socket.on("error", () => {});
	socket.on("open", () => socket.send(send));
	const ended = new Promise((resolve) => socket.once("close", resolve));
	await Promise.race([ended, vi.waitFor(() => expect(got.length).toBeGreaterThan(1), 1500).catch(() => {})]);
	socket.terminate();
	return got;
}

it("pairs once, only with the server of the code", async () => {
	const code = codeNow();
	const paired = await pairWith(code);
	expect(paired).toMatchObject({ address: "127.0.0.1", port, name: "teste" });
	expect(computers).toHaveLength(1);
	expect(JSON.stringify(computers)).not.toContain(paired.token);
	await expect(pairWith(code)).rejects.toThrow(/recusou/);
	// Another device in the same address: the secret must not go to it.
	const redeem = vi.spyOn(access, "redeem");
	await expect(pairWith(codeNow("0".repeat(32)))).rejects.toThrow(/Outro aparelho/);
	expect(redeem).not.toHaveBeenCalled();
	await expect(pairWith("qualquer coisa")).rejects.toThrow(/inválido/);
	await expect(pairWith(encodePairing({ address: "8.8.8.8", port, fingerprint: certificate.fingerprint, secret: "AAAAAAAA" }))).rejects.toThrow(/rede local/);
});

it("carries the commands, the errors and who left", async () => {
	const { link } = connected(await pairWith(codeNow()));
	expect(await link.call("cameras:list", page, ["a", undefined])).toEqual({ channel: "cameras:list", args: ["a"] });
	run.mockRejectedValueOnce(new Error("Câmera não encontrada."));
	await expect(link.call("cameras:check", page, ["x"])).rejects.toThrow("Câmera não encontrada.");

	const left = vi.fn();
	run.mockImplementationOnce(async (_channel: string, caller: Caller) => void caller.onGone(left));
	const { caller, leave } = createCaller("9");
	await link.call("recordings:list", caller, []);
	leave();
	await vi.waitFor(() => expect(left).toHaveBeenCalled());
	const another = vi.fn();
	run.mockImplementationOnce(async (_channel: string, caller: Caller) => void caller.onGone(another));
	await link.call("recordings:list", page, []);
	link.close();
	await vi.waitFor(() => expect(another).toHaveBeenCalled());
});

it("knows the version of the server, asks it to update and hears how it goes", async () => {
	const told = vi.fn();
	const { link } = connected(await pairWith(codeNow()), { told });
	await vi.waitFor(() => expect(link.about()).toEqual({ version: "0.0.0", upgrade }));
	expect(told).toHaveBeenCalled();
	link.upgrade("0.54.0");
	await vi.waitFor(() => expect(asked).toEqual(["0.54.0"]));
	upgrade = { enabled: true, progress: { state: "installing", version: "0.54.0" } };
	door.tellUpgrade();
	await vi.waitFor(() => expect(link.about()?.upgrade).toEqual(upgrade));
	// The restart: what was known stays on the screen.
	await door.close();
	await vi.waitFor(() => expect(link.state()).toBe("lost"));
	expect(link.about()?.upgrade).toEqual(upgrade);
	expect(() => link.upgrade("0.54.0")).toThrow();
	expect(run).not.toHaveBeenCalled();
});
it("does not ask a server that did not allow it", async () => {
	upgrade = { enabled: false, progress: null };
	const { link } = connected(await pairWith(codeNow()));
	await vi.waitFor(() => expect(link.about()).not.toBeNull());
	expect(() => link.upgrade("0.54.0")).toThrow();
	expect(asked).toEqual([]);
});
it("closes the door to anything but a version", async () => {
	const { token } = await pairWith(codeNow());
	for (const wrong of ["0.54.0; id", "", "../x", 5]) {
		const socket = new WebSocket(`wss://127.0.0.1:${port}/controle`, { rejectUnauthorized: false, headers: { Authorization: `Bearer ${token}` } });
		socket.on("open", () => socket.send(JSON.stringify({ upgrade: wrong })));
		expect((await once(socket, "close"))[0]).toBe(1008);
	}
	expect(asked).toEqual([]);
});
it.each([
	["an older server, that says nothing of updates", 1, undefined, "update-server", null],
	["a newer one, with a state unknown here", 99, { enabled: true, progress: { state: "checking", version: "0.99.0" } }, "update-app", { enabled: true, progress: null }],
])("understands %s", async (_what, protocol, sent, state, expected) => {
	const target = await pairWith(codeNow());
	await door.close();
	const old = createHttps({ key: certificate.key, cert: certificate.certificate }).listen(port, "127.0.0.1");
	await once(old, "listening");
	const sockets = new WebSocketServer({ server: old });
	const got: string[] = [];
	sockets.on("connection", (client) => {
		client.send(JSON.stringify({ hello: { protocol, version: "0.1.0", name: "x", id: "y", upgrade: sent } }));
		client.on("message", (data) => got.push(String(data)));
	});
	try {
		const { link } = connected(target);
		await vi.waitFor(() => expect(link.state()).toBe(state));
		expect(link.about()).toEqual({ version: "0.1.0", upgrade: expected });
		if (expected) {
			link.upgrade("0.99.1");
			await vi.waitFor(() => expect(got).toEqual(['{"upgrade":"0.99.1"}']));
		}
	} finally {
		for (const client of sockets.clients) client.terminate();
		old.close();
	}
});

it("tells every computer of a change, but the page that made it", async () => {
	const { link, events } = connected(await pairWith(codeNow()));
	let who = "";
	run.mockImplementationOnce(async (_channel: string, caller: Caller) => {
		who = caller.id;
	});
	await link.call("layouts:update", page, [{}]);
	door.publish("data", who);
	door.publish("data", "outro/7");
	await vi.waitFor(() => expect(events).toHaveLength(2));
	expect(events).toEqual([["data", "7", undefined], ["data", undefined, undefined]]);
});

it("comes back by itself when the server does, and says when it was removed", async () => {
	const { link, states } = connected(await pairWith(codeNow()));
	await link.call("cameras:list", page, []);
	run.mockImplementationOnce(() => new Promise(() => {}));
	const stuck = link.call("cameras:test", page, []);
	await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
	const same = port;
	await door.close();
	await expect(stuck).rejects.toThrow(/sem resposta/);
	await expect(link.call("cameras:list", page, [])).rejects.toThrow(/sem resposta/);
	await openDoor(same);
	await vi.waitFor(() => expect(link.state()).toBe("connected"));
	expect(states).toEqual(["connected", "lost", "connected"]);

	access.revoke(computers[0].id);
	door.sweep();
	await vi.waitFor(() => expect(link.state()).toBe("refused"));
});

it("says which side must be updated", async () => {
	const target = await pairWith(codeNow());
	const old = connected(target);
	vi.spyOn(JSON, "parse").mockImplementationOnce(() => ({ hello: { protocol: 0, version: "0.1.0", name: "teste", id: "x" } }));
	await vi.waitFor(() => expect(old.link.state()).toBe("update-server"));
	await expect(old.link.call("cameras:list", page, [])).rejects.toThrow();
	vi.restoreAllMocks();
});

it("carries the video only of known cameras, only to the pages of the app", async () => {
	const target = await pairWith(codeNow());
	const { link } = connected(target);
	const ports = { api: await freePort(), webrtc: await freePort() };
	tunnel = await openTunnel(link, target, ports);
	const own = { Origin: `http://127.0.0.1:${ports.api}` };
	const video = `ws://127.0.0.1:${ports.api}/api/ws?src=`;
	expect(await watch(`${video}camera_a_high`, own)).toEqual([answer, "bytes 3"]);
	expect(heard).toEqual([{ url: "/api/ws?src=camera_a_high", messages: ['{"type":"mse","value":"avc1"}'] }]);

	expect(await watch(`${video}camera_a_high`, { Origin: "https://exemplo.com" })).toEqual([]);
	expect(await watch(`${video}camera_a_high`, {})).toEqual([]);
	expect(await watch(`${video}rtsp://outra`, own)).toEqual([]);
	expect(heard).toHaveLength(1);
	// Only what the page of the app sends.
	expect(await watch(`${video}camera_a_high`, own, '{"type":"publish","value":"x"}')).toEqual([]);
	expect(heard[1]?.messages ?? []).toEqual([]);

	const get = (url: string, headers = {}) =>
		new Promise<[number, string]>((resolve, reject) => {
			request({ host: "127.0.0.1", port: ports.api, path: url, headers }, (response) => {
				let body = "";
				response.on("data", (chunk) => (body += chunk));
				response.on("end", () => resolve([response.statusCode ?? 0, body]));
			}).on("error", reject).end();
		});
	expect(await get("/api/stream.mp4?src=camera_a_high&rotate=90", tunnelHeaders)).toEqual([200, "vídeo /api/stream.mp4?src=camera_a_high&rotate=90"]);
	expect((await get("/api/stream.mp4?src=camera_a_high"))[0]).toBe(403);
	expect((await get("/api/streams", tunnelHeaders))[0]).toBe(403);
	writeFileSync(path.join(folder, "1.mp4"), "0123456789");
	expect(await get("/gravacao?camera=a&arquivo=1.mp4", tunnelHeaders)).toEqual([200, "0123456789"]);
	expect(await get("/gravacao?camera=a&arquivo=1.mp4", { ...tunnelHeaders, Range: "bytes=2-4" })).toEqual([206, "234"]);
	expect((await get("/gravacao?camera=a&arquivo=1.mp4"))[0]).toBe(403);
	expect((await get("/gravacao?camera=b&arquivo=1.mp4", tunnelHeaders))[0]).toBe(404);
	expect((await get("/gravacao?camera=a&arquivo=../certificado.json", tunnelHeaders))[0]).toBe(404);

	const rtc = connect(ports.webrtc, "127.0.0.1");
	rtc.write("stun");
	expect(String((await once(rtc, "data"))[0])).toBe("stun");
	const ended = once(rtc, "close");
	tunnel.drop();
	await ended;
});

it("nobody without a token gets anything", async () => {
	for (const place of ["/controle", "/video?src=camera_a_high", "/webrtc"]) {
		for (const headers of [{}, { Authorization: `Bearer ${"a".repeat(43)}` }] as Record<string, string>[]) {
			const socket = new WebSocket(`wss://127.0.0.1:${port}${place}`, { ca: certificate.certificate, checkServerIdentity: () => undefined, headers });
			const [error] = await once(socket, "error");
			expect(String(error)).toContain("401");
		}
	}
	expect(heard).toEqual([]);
});

it("does not repeat to the camera a password it has just refused", async () => {
	const target = await pairWith(codeNow());
	const { link } = connected(target);
	const ports = { api: await freePort(), webrtc: await freePort() };
	tunnel = await openTunnel(link, target, ports);
	const own = { Origin: `http://127.0.0.1:${ports.api}` };
	answer = '{"type":"error","value":"mse: streams: wrong user/pass"}';
	await watch(`ws://127.0.0.1:${ports.api}/api/ws?src=camera_a_low`, own);
	expect(heard).toHaveLength(1);
	expect(locks.blocked("aparelho")).not.toBeNull();
	const [reply] = await watch(`ws://127.0.0.1:${ports.api}/api/ws?src=camera_b_low`, own);
	expect(JSON.parse(reply)).toEqual({ type: "error", value: "mse: wrong user/pass" });
	expect(heard).toHaveLength(1);
});

it("copies whole files, without replacing any and without leaving halves", async () => {
	const { Readable } = await import("node:stream");
	const out = path.join(folder, "videos");
	(await import("node:fs")).mkdirSync(out);
	writeFileSync(path.join(out, "Portão.mp4"), "antigo");
	const wanted = (name: string, text: string, size = text.length) => ({ name, size, open: async () => Readable.from([Buffer.from(text)]) });
	const steps: number[][] = [];
	const save = (files: ReturnType<typeof wanted>[], signal = new AbortController().signal) => saveFiles({ folder: out, files, signal, progress: (...step) => steps.push(step) });
	await save([wanted("Portão", "novo"), wanted("Sala", "outro")]);
	expect(readdirSync(out).sort()).toEqual(["Portão (2).mp4", "Portão.mp4", "Sala.mp4"]);
	expect(readFileSync(path.join(out, "Portão.mp4"), "utf8")).toBe("antigo");
	expect(steps.at(-1)).toEqual([9, 9]);
	await expect(save([wanted("Corte", "metade", 100)])).rejects.toThrow(/caiu/);
	const stop = new AbortController();
	const endless = { name: "Longo", size: 1e9, open: async () => new Readable({ read() { setTimeout(() => this.push(Buffer.alloc(10)), 5); } }) };
	const running = save([endless], stop.signal);
	setTimeout(() => stop.abort(), 50);
	await expect(running).rejects.toThrow(/cancelada/);
	expect(readdirSync(out)).toHaveLength(3);
	await expect(saveFiles({ folder: path.join(folder, "nada"), files: [wanted("x", "x")], signal: new AbortController().signal, progress() {} })).rejects.toThrow(/pasta/);
});

it("only a paired computer, in the local network, grants access from the internet", async () => {
	const { isServerChannel } = await import("../src/main/serverMode/places");
	const { IPC_CHANNELS: C } = await import("@shared/ipc.types");
	for (const channel of [C.outsidePair, C.outsideChangeDevice, C.outsideRevoke]) expect(isServerChannel(channel), channel).toBe(true);
	const { link } = connected(await pairWith(codeNow()));
	await link.call(C.outsidePair, page, [["a"], { recordings: true }]);
	expect(run).toHaveBeenCalledWith(C.outsidePair, expect.anything(), [["a"], { recordings: true }], expect.anything());
	access.revoke(computers[0].id);
	door.sweep();
	await vi.waitFor(() => expect(link.state()).toBe("refused"));
	await expect(link.call(C.outsidePair, page, [["a"]])).rejects.toThrow();
	expect(run).toHaveBeenCalledTimes(1);
});
