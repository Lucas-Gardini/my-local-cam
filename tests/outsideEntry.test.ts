import { once } from "node:events";
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type { Access, StoredDevice } from "../src/main/remote/access";
import type { RemoteServer } from "../src/main/remote/server";
import { allowedCameras } from "../src/main/remote/shared";
import { addressOf } from "../src/server/control";
import { openOutsideDevices } from "../src/server/outside/devices";
import { createEntry } from "../src/server/outside/entry";

const NAME = "cameras.exemplo.com";
const ORIGIN = `https://${NAME}`;
const MSE = '{"type":"mse","value":"avc1.640029"}';
const cameras = ["Sala", "Porta"].map((name) => ({
	id: name.toLowerCase(),
	name,
	orientation: { rotation: 0 as const, mirrored: false },
	lowStreamName: `${name}_low`,
	highStreamName: `${name}_high`,
}));
let folder: string;
let socket: string;
let entry: RemoteServer;
let access: Access;
let stored: StoredDevice[];
let bridge: WebSocketServer;
let asked: string[];
/** What go2rtc was told. */
let told: string[];
let listening: boolean;
let cuts: string[];
/** The words of go2rtc when a camera fails. */
let failure: string;
/** What went by the data channel. */
let carried: string[];
/** Keeps the closing of a file waiting. */
let cutting: Promise<void>;
let home: string | null;
/** The direct way, as the server sees it. */
let way: { open: boolean; ended: number };

beforeEach(async () => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-entrada-"));
	socket = path.join(folder, "fora.sock");
	stored = [];
	asked = [];
	told = [];
	home = null;
	cuts = [];
	failure = "";
	carried = [];
	cutting = Promise.resolve();
	for (const name of ["a.mp4", "escondido.mp4"]) writeFileSync(path.join(folder, name), "0123456789");
	// Larger than what fits on the way, without writing it to the disk.
	truncateSync(path.join(folder, "a.mp4"), 16_000_000);
	way = { open: true, ended: 0 };
	bridge = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	await once(bridge, "listening");
	bridge.on("connection", (client, { url }) => {
		asked.push(url ?? "");
		client.on("message", (data) => {
			told.push(String(data));
			if (failure) return client.send(JSON.stringify({ type: "error", value: `${JSON.parse(String(data)).type}: ${failure}` }));
			if (!String(data).includes("webrtc")) return client.send(Buffer.from([1, 2, 3]));
			client.send(JSON.stringify({ type: "webrtc/candidate", value: "candidate:1 1 udp 1 127.0.0.1 8555 typ host" }));
			client.send(JSON.stringify({ type: "webrtc/answer", value: "answer of go2rtc" }));
		});
	});
	access = openOutsideDevices({ read: () => stored, write: (list) => void (stored = list), now: Date.now });
	entry = createEntry({
		name: NAME,
		access,
		cameras: (device) => allowedCameras(cameras, device),
		layouts: () => [],
		bridgeUrl: () => `ws://127.0.0.1:${(bridge.address() as AddressInfo).port}`,
		local: () => home,
		recordings: {
			day: () => ({ day: "", today: "2027-01-01", start: 0, end: 9, now: 5, pieces: [{ file: "a.mp4", from: 1, to: 2, size: 9, video: "avc1", audio: null }], protections: [], recordingFrom: null, oldest: null }),
			find: (camera, file) => (camera === "sala" && file === "a.mp4" ? path.join(folder, file) : null),
			cut: async (camera) => {
				cuts.push(camera);
				await cutting;
			},
			warnings: () => [
				{ kind: "disk", name: "hd" },
				{ kind: "camera", name: "Sala", reason: "timeout" },
				{ kind: "camera", name: "Porta", reason: "timeout" },
			],
		},
		direct: {
			data: {
				attach(_device, _request, { open: opened }) {
					setTimeout(opened);
					return { send: (part) => void carried.push(String(part)), end() {} };
				},
			},
			ready: () => way.open,
			cleanOffer: (sdp) => (sdp === "good" ? "clean" : null),
			admit: async (answer) => (way.open ? { answer: `house: ${answer}`, end: () => void way.ended++ } : null),
		},
		changed: () => {},
	});
	await entry.listenAt(socket);
	listening = true;
});
afterEach(async () => {
	if (listening) await entry.close();
	for (const client of bridge.clients) client.terminate();
	bridge.close();
	rmSync(folder, { recursive: true });
});

type Headers = Record<string, string>;
function call(url: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Headers; body?: string } = {}) {
	return new Promise<{ status: number; body: string; cookie: string }>((resolve, reject) => {
		const sent = request({ socketPath: addressOf(socket), path: url, method, headers: { host: NAME, ...headers } }, (response) => {
			let text = "";
			response.on("data", (part) => {
				text += part;
			});
			response.on("end", () => resolve({ status: response.statusCode ?? 0, body: text, cookie: response.headers["set-cookie"]?.[0] ?? "" }));
		});
		sent.on("error", reject);
		sent.end(body);
	});
}
const redeem = (code: string, headers: Headers = {}) =>
	call("/api/pair", { method: "POST", headers: { origin: ORIGIN, "x-real-ip": "203.0.113.1", ...headers }, body: JSON.stringify({ code }) });
async function enter(cameraIds = ["sala", "porta"], permissions = {}) {
	return (await redeem(access.pair({ cameraIds, ...permissions }).code)).cookie.split(";")[0];
}
function open(query: string, headers: Headers) {
	const client = new WebSocket(`ws://${NAME}/ws?${query}`, {
		headers: { origin: ORIGIN, ...headers },
		createConnection: () => connect(addressOf(socket)),
	});
	return new Promise<WebSocket | number>((resolve) => {
		client.on("open", () => resolve(client));
		client.on("unexpected-response", (_request, { statusCode }) => resolve(statusCode ?? 0));
		client.on("error", () => {});
	});
}
async function watch(cookie: string, query = "camera=sala") {
	const client = await open(query, { cookie });
	expect(client).toBeInstanceOf(WebSocket);
	return client as WebSocket;
}

it.each(["outro.exemplo.com", "127.0.0.1", `${NAME}.outro.com`])("does not answer as %s", async (host) => {
	const cookie = await enter();
	expect((await call("/", { headers: { host } })).status).toBe(421);
	expect(await open("camera=sala", { host, cookie })).toBe(421);
});
it.each([`http://${NAME}`, "https://outro.com", "null"])("refuses what comes from %s", async (origin) => {
	const { code } = access.pair({ cameraIds: ["sala"] });
	expect((await redeem(code, { origin })).status).toBe(403);
	expect(access.pairing()).not.toBeNull();
	expect(await open("camera=sala", { origin, cookie: await enter() })).toBe(403);
});
it("says nothing of the house to who has no access", async () => {
	expect((await call("/")).status).toBe(200);
	const state = await call("/api/state");
	expect(state).toMatchObject({ status: 401, body: "" });
	expect(await open("camera=sala", {})).toBe(401);
	expect((await redeem("AAAAAAAA")).status).toBe(403);
	expect(asked).toEqual([]);
});
it("keeps the access in a cookie only of this site, for 14 days", async () => {
	const { status, cookie } = await redeem(access.pair({ cameraIds: ["sala"] }).code);
	expect(status).toBe(204);
	expect(cookie).toMatch(/^__Host-mlc=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=1209600; Secure$/);
	const state = await call("/api/state", { headers: { cookie: cookie.split(";")[0] } });
	expect(state.cookie).toBe(cookie);
	expect(stored[0].lastAddress).toBe("203.0.113.1");
});
it("does not take the cookie of the local network", async () => {
	const cookie = await enter();
	expect((await call("/api/state", { headers: { cookie: cookie.replace("__Host-", "") } })).status).toBe(401);
});
it("shows only the granted cameras, and none when the list is empty", async () => {
	const names = async (cookie: string) => JSON.parse((await call("/api/state", { headers: { cookie } })).body).cameras.map(({ name }: { name: string }) => name);
	const cookie = await enter(["sala"]);
	expect(await names(cookie)).toEqual(["Sala"]);
	expect(await open("camera=porta", { cookie })).toBe(404);
	expect(await open("camera=Sala_low", { cookie })).toBe(404);
	const nothing = await enter([]);
	expect(await names(nothing)).toEqual([]);
	expect(await open("camera=sala", { cookie: nothing })).toBe(404);
	expect(asked).toEqual([]);
});
it("carries the video", async () => {
	const client = await watch(await enter());
	client.send(MSE);
	expect((await once(client, "message"))[0]).toEqual(Buffer.from([1, 2, 3]));
	expect(asked).toEqual(["/api/ws?src=Sala_low"]);
});
it("three devices at a time, and one video in HD for each", async () => {
	const cookies = [];
	for (let i = 0; i < 4; i++) cookies.push(await enter());
	const first = await watch(cookies[0], "camera=sala&quality=high");
	expect(await open("camera=porta&quality=high", { cookie: cookies[0] })).toBe(503);
	await watch(cookies[0], "camera=porta");
	await watch(cookies[1], "camera=sala&quality=high");
	await watch(cookies[2]);
	expect(await open("camera=sala", { cookie: cookies[3] })).toBe(503);
	// A browser does not say why a video was refused: the page learns it here.
	const busy = async (cookie: string) => JSON.parse((await call("/api/state", { headers: { cookie } })).body).busy;
	expect(await Promise.all(cookies.map(busy))).toEqual([false, false, false, true]);
	first.close();
	await once(first, "close");
	await watch(cookies[0], "camera=porta&quality=high");
});
const FILE = "/gravacao?camera=sala&arquivo=a.mp4";
const DAY = "/api/gravacoes?camera=sala&dia=2027-01-01";
/** A file on its way, read only a little, as a video that has enough. */
async function download(cookie: string) {
	const sent = request({ socketPath: addressOf(socket), path: FILE, headers: { host: NAME, cookie } });
	sent.on("error", () => {});
	sent.end();
	const [response] = await once(sent, "response");
	const ended = new Promise<string>((resolve) => response.once("error", () => resolve("cut")).once("end", () => resolve("whole")));
	return { status: response.statusCode, ended, rest: () => (response.resume(), ended), leave: () => sent.destroy() };
}
it("shows the recordings only to who was allowed: absent is no", async () => {
	for (const permissions of [{}, { recordings: undefined }, { recordings: false }, { control: true }]) {
		const cookie = await enter(undefined, permissions);
		for (const url of [FILE, DAY, `${DAY}&agora=1`]) expect((await call(url, { headers: { cookie } })).status, url).toBe(403);
		expect(JSON.parse((await call("/api/state", { headers: { cookie } })).body)).toMatchObject({ recordings: false, warnings: [] });
	}
	expect(cuts).toEqual([]);
	expect((await call(FILE)).status).toBe(401);
	expect((await call(DAY)).status).toBe(401);
	const cookie = await enter(["sala"], { recordings: true });
	expect(JSON.parse((await call("/api/state", { headers: { cookie } })).body)).toMatchObject({
		recordings: true,
		// Nothing of a camera it cannot see.
		warnings: [{ kind: "disk", name: "hd" }, { kind: "camera", name: "Sala" }],
	});
	expect(JSON.parse((await call(DAY, { headers: { cookie } })).body).pieces).toHaveLength(1);
	expect((await call(FILE, { headers: { cookie, range: "bytes=2-4" } }))).toMatchObject({ status: 206, body: "234" });
});
it("reaches no camera that was not granted, and no file out of the catalog", async () => {
	const cookie = await enter(["sala"], { recordings: true });
	const status = async (url: string) => (await call(url, { headers: { cookie } })).status;
	expect(await status("/gravacao?camera=porta&arquivo=a.mp4")).toBe(404);
	expect(await status("/api/gravacoes?camera=porta&dia=2027-01-01&agora=1")).toBe(404);
	for (const file of ["escondido.mp4", "../a.mp4", "..%2Ffora.json", "%2Fetc%2Fpasswd", ""]) expect(await status(`/gravacao?camera=sala&arquivo=${file}`), file).toBe(404);
	expect(cuts).toEqual([]);
});
it("a recording is for watching: as an address of the browser, it does not open", async () => {
	const cookie = await enter(undefined, { recordings: true });
	expect((await call(FILE, { headers: { cookie, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } })).status).toBe(403);
	expect((await call(FILE, { headers: { cookie, range: "bytes=0-1", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "video" } })).status).toBe(206);
});
it.each([
	["the permission", (id: string) => access.change(id, { recordings: false })],
	["the camera", (id: string) => access.change(id, { cameraIds: ["porta"] })],
	["the device", (id: string) => access.revoke(id)],
])("taking away %s cuts the file on its way", async (_what, take) => {
	const other = await download(await enter(undefined, { recordings: true }));
	const file = await download(await enter(undefined, { recordings: true }));
	const { id } = stored[1];
	expect(entry.isWatching(id)).toBe(true);
	take(id);
	entry.sweep();
	expect(await file.rest()).toBe("cut");
	expect(entry.isWatching(id)).toBe(false);
	expect(await other.rest()).toBe("whole");
});
it("turning the access off cuts the file on its way", async () => {
	const file = await download(await enter(undefined, { recordings: true }));
	await entry.close();
	listening = false;
	expect(await file.rest()).toBe("cut");
});
it("closes the file being recorded only now and then, whoever asks", async () => {
	const [one, two] = [await enter(undefined, { recordings: true }), await enter(undefined, { recordings: true })];
	const now = vi.spyOn(Date, "now");
	try {
		const start = Date.now();
		for (const cookie of [one, two, one]) expect((await call(`${DAY}&agora=1`, { headers: { cookie } })).status).toBe(200);
		expect(cuts).toEqual(["sala"]);
		await call("/api/gravacoes?camera=porta&dia=2027-01-01&agora=1", { headers: { cookie: one } });
		now.mockReturnValue(start + 31_000);
		await call(`${DAY}&agora=1`, { headers: { cookie: two } });
		expect(cuts).toEqual(["sala", "porta", "sala"]);
	} finally {
		now.mockRestore();
	}
});
it("says nothing of the day when the permission goes away while the file closes", async () => {
	const cookie = await enter(undefined, { recordings: true });
	let finish = () => {};
	cutting = new Promise((resolve) => (finish = resolve));
	const answer = call(`${DAY}&agora=1`, { headers: { cookie } });
	await vi.waitFor(() => expect(cuts).toHaveLength(1));
	access.change(stored[0].id, { recordings: false });
	finish();
	expect(await answer).toMatchObject({ status: 403, body: "" });
});
it("the oldest file of a phone gives its place, and the others go on", async () => {
	const cookie = await enter(undefined, { recordings: true });
	const files = [];
	for (let i = 0; i < 7; i++) files.push(await download(cookie));
	expect(files.map(({ status }) => status)).toEqual(Array(7).fill(200));
	expect(await files[0].rest()).toBe("cut");
	expect(await Promise.all(files.slice(1).map((file) => file.rest()))).toEqual(Array(6).fill("whole"));
});
it("who watches a recording also takes one of the three places", async () => {
	const cookies = [];
	for (let i = 0; i < 4; i++) cookies.push(await enter(undefined, { recordings: true }));
	const files = [await download(cookies[0]), await download(cookies[1])];
	await watch(cookies[2]);
	const last = { headers: { cookie: cookies[3] } };
	expect((await call(FILE, last)).status).toBe(503);
	expect(await open("camera=sala", { cookie: cookies[3] })).toBe(503);
	expect(JSON.parse((await call("/api/state", last)).body).busy).toBe(true);
	// Who is already inside goes on.
	expect((await call(FILE, { headers: { cookie: cookies[2], range: "bytes=0-1" } })).status).toBe(206);
	files[0].leave();
	await vi.waitFor(async () => expect((await call(FILE, { headers: { cookie: cookies[3], range: "bytes=0-1" } })).status).toBe(206));
});
it.each([
	["dial tcp 192.168.0.9:554: i/o timeout", "timeout"],
	["dial tcp 192.168.0.9:554: connect: connection refused", "unavailable"],
	["wrong user/pass rtsp://admin:segredo@192.168.0.9", "authentication"],
	["codecs not matched: video:H265 => video:H264", "unsupported-codec"],
	['Get "http://admin:segredo@192.168.0.9/x": weird', "unknown"],
])("of a failure, a phone only learns the cause: %s", async (words, cause) => {
	failure = words;
	const cookie = await enter();
	const far = await watch(cookie);
	far.send(MSE);
	expect(String((await once(far, "message"))[0])).toBe(`{"type":"error","value":"mse: ${cause}"}`);
	const near = await watch(cookie, "camera=sala&path=direct");
	near.send(offer("good"));
	expect(String((await once(near, "message"))[0])).toBe(`{"type":"error","value":"webrtc: ${cause}"}`);
	const data = await watch(cookie, "camera=porta&path=data&formats=avc1.640029");
	data.send(JSON.stringify({ id: 0, offer: "x" }));
	await vi.waitFor(() => expect(carried).toEqual([`{"type":"error","value":"mse: ${cause}"}`]));
});
it("has nothing that changes the house", async () => {
	const cookie = await enter(undefined, { recordings: true });
	for (const url of ["/api/streams", "/api/download", "/gravacao/a.mp4", "/../etc/passwd", "//x"])
		expect((await call(url, { headers: { cookie } })).status, url).toBe(404);
	for (const url of ["/", FILE, DAY]) expect((await call(url, { method: "POST", headers: { cookie } })).status, url).toBe(405);
});
it("ends the video when the device, the camera or the access goes away", async () => {
	const [one, two] = [await enter(), await enter()];
	const [removed, sala, porta] = [await watch(one), await watch(two), await watch(two, "camera=porta")];
	access.revoke(stored[0].id);
	entry.sweep();
	await once(removed, "close");
	access.change(stored[0].id, { cameraIds: ["sala"] });
	entry.sweep();
	await once(porta, "close");
	expect(sala.readyState).toBe(WebSocket.OPEN);
	const closed = once(sala, "close");
	await entry.close();
	listening = false;
	await closed;
});
it.each([{}, { "x-real-ip": "" }, { "x-real-ip": "lixo" }])("who comes without a valid address counts as a single visitor: %o", async (headers) => {
	const send = (code: string, extra: Headers) => call("/api/pair", { method: "POST", headers: { origin: ORIGIN, ...extra }, body: JSON.stringify({ code }) });
	const { code } = access.pair({ cameraIds: ["sala"] });
	for (let i = 0; i < 5; i++) expect((await send("AAAAAAAA", headers as Headers)).status).toBe(403);
	expect((await send(code, { "x-real-ip": "outro lixo" })).status).toBe(429);
	expect((await send(code, { "x-real-ip": "203.0.113.5" })).status).toBe(204);
});
it("opens again over what a power failure left", async () => {
	await entry.close();
	await entry.listenAt(socket);
	expect((await call("/")).status).toBe(200);
});
it("says the address in the house only to who has access, and only while it exists", async () => {
	const cookie = await enter();
	const state = async () => JSON.parse((await call("/api/state", { headers: { cookie } })).body);
	expect((await state()).local).toBeNull();
	home = "http://mylocalcam-casa.local:8377";
	expect((await state()).local).toBe(home);
	expect((await call("/api/state")).body).toBe("");
	expect((await call("/worker.js")).status).toBe(200);
});
it("the same camera in HD takes the place of the connection that the phone lost", async () => {
	const cookie = await enter();
	const lost = await watch(cookie, "camera=sala&quality=high");
	const ended = once(lost, "close");
	await watch(cookie, "camera=sala&quality=high");
	await ended;
});
it("a grid opens again after the network changes", async () => {
	const cookie = await enter();
	for (let i = 0; i < 9; i++) await watch(cookie, i % 2 ? "camera=porta" : "camera=sala");
	await watch(cookie, "camera=sala");
});
const offer = (value: string) => JSON.stringify({ type: "webrtc/offer", value });
it("arranges the video inside the house, and says nothing of go2rtc", async () => {
	const cookie = await enter(["sala"]);
	const client = await watch(cookie, "camera=sala&path=direct");
	client.send(offer("good"));
	// Neither what was offered, nor what comes after it.
	client.send(JSON.stringify({ type: "webrtc/candidate", value: "candidate:1 1 tcp 1 192.168.0.1 80 typ host" }));
	client.send(offer("good"));
	expect(JSON.parse(String((await once(client, "message"))[0]))).toEqual({ type: "webrtc/answer", value: "house: answer of go2rtc" });
	expect(asked).toEqual(["/api/ws?src=Sala_low"]);
	expect(told).toEqual([offer("clean")]);
	expect(await open("camera=porta&path=direct", { cookie })).toBe(404);
	expect(await open("camera=sala&path=direct", {})).toBe(401);
	// Without the access, the video that goes another way also ends.
	access.revoke(access.list()[0].id);
	entry.sweep();
	await once(client, "close");
	expect(way.ended).toBe(1);
});
it("the direct way takes nothing but a good offer", async () => {
	const cookie = await enter();
	const bad = await watch(cookie, "camera=sala&path=direct");
	bad.send(offer("sendrecv"));
	await once(bad, "close");
	const other = await watch(cookie, "camera=sala&path=direct");
	other.send(MSE);
	// And the way of always takes no offer at all.
	const usual = await watch(cookie);
	usual.send(offer("good"));
	usual.send(MSE);
	expect((await once(usual, "message"))[1]).toBe(true);
	expect(asked).toHaveLength(3);
	way.open = false;
	expect(await open("camera=sala&path=direct", { cookie })).toBe(404);
	expect(JSON.parse((await call("/api/state", { headers: { cookie } })).body).direct).toBe(false);
});
it("the direct way does not take the place of the video through the internet", async () => {
	const cookie = await enter();
	await watch(cookie, "camera=sala&quality=high");
	await watch(cookie, "camera=porta&quality=high&path=direct");
	await watch(cookie, "camera=sala&quality=high&path=direct");
	expect(await open("camera=porta&quality=high", { cookie })).toBe(503);
});
it("half a request does not hold a place for long", async () => {
	const half = connect(addressOf(socket));
	half.write(`POST /api/pair HTTP/1.1\r\nHost: ${NAME}\r\nOrigin: ${ORIGIN}\r\nContent-Length: 50\r\n\r\n{`);
	half.resume();
	half.on("error", () => {});
	const start = Date.now();
	await once(half, "close");
	expect(Date.now() - start).toBeLessThan(14_000);
}, 40_000);
it("a failure while opening a video does not end the server", async () => {
	const cookie = await enter();
	access.device = () => {
		throw new Error("x");
	};
	expect(await open("camera=sala", { cookie })).toBe(500);
	expect((await call("/")).status).toBe(200);
});
