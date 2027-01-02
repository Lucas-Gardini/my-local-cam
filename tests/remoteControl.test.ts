import { once } from "node:events";
import { request } from "node:http";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type { Camera, PtzMove } from "@shared/camera.types";
import { createMotion } from "../src/main/cameras/ptzMotion";
import { createAccess, type StoredDevice } from "../src/main/remote/access";
import { createControl, type Talk } from "../src/main/remote/control";
import { allowedCameras } from "../src/main/remote/shared";
import { createRemoteServer, type RemoteServer } from "../src/main/remote/server";

const camera = (id: string, rest: Partial<Camera> = {}) =>
	({ id, name: id, sourceType: "onvif", xaddrs: "http://192.0.2.1/onvif", username: "ana", password: "segredo", enabled: true, updatedAt: "1", ...rest }) as Camera;
const shared = ["sala", "porta"].map((id) => ({ id, name: id, orientation: { rotation: 0 as const, mirrored: false }, lowStreamName: `${id}_low`, highStreamName: `${id}_high` }));
let cameras: Camera[];
let stored: StoredDevice[];
let access: ReturnType<typeof createAccess>;
let server: RemoteServer;
let port: number;
let locked: boolean;
/** What the cameras received, and when. */
let log: { what: string; at: number }[];
let refuses: string | null;
/** Holds the answers of the camera. */
let slow: Promise<void> | null;
let gate: Promise<void> | null = null;
let calls: { positions: number; checks: number; waiting: number };
let asked: string[];
let admits: boolean;
let speeches: { id: string; sound: number; ended: boolean; heard: Parameters<Talk["start"]>[1] }[];

beforeEach(async () => {
	cameras = [camera("sala"), camera("porta", { orientation: { rotation: 90, mirrored: false } })];
	[stored, log, asked, speeches, refuses, admits, locked, slow] = [[], [], [], [], null, true, false, null];
	calls = { positions: 0, checks: 0, waiting: 0 };
	const note = (what: string) => void log.push({ what, at: Date.now() });
	const motions = new Map(
		["sala", "porta"].map((id) => [id, createMotion({ move: async ({ x, y, zoom }) => note(`${id} ${x} ${y} ${zoom}`), stop: async () => note(`${id} parou`) })]),
	);
	const talk: Talk = {
		async check({ id }) {
			calls.checks++;
			return id === "sala";
		},
		start({ id }, heard) {
			if (speeches.some((speech) => speech.id === id && !speech.ended)) return null;
			const speech = { id, sound: 0, ended: false, heard };
			speeches.push(speech);
			queueMicrotask(heard.open);
			return { sound: (part) => void (speech.sound += part.length), end: () => void (speech.ended = true) };
		},
	};
	access = createAccess({ read: () => stored, write: (list) => void (stored = list), now: Date.now });
	server = createRemoteServer({
		access,
		cameras: (device) => allowedCameras(shared, device),
		layouts: () => [],
		isLocked: () => locked,
		changed: () => {},
		bridgeUrl: () => "ws://127.0.0.1:9",
		assets: {},
		control: createControl({
			camera: (id) => cameras.find((entry) => entry.id === id),
			async admit() {
				await gate;
				return admits ? { heard() {}, end() {} } : null;
			},
			ptz: {
				async capabilities({ id }) {
					asked.push(id);
					await slow;
					if (refuses) throw new Error(refuses);
					return { panTilt: true, zoom: false };
				},
				move: async ({ id }, move) => (move ? motions.get(id)?.move(move) : motions.get(id)?.stop()),
				async positions() {
					calls.positions++;
					return { home: true, positions: [{ token: "1", name: "Portão" }] };
				},
				async goTo(_camera, token) {
					if (token !== "1" && token !== null) throw new Error("Posição desconhecida.");
					note(`ir ${token}`);
					calls.waiting++;
					await slow;
					calls.waiting--;
				},
			},
			talk,
		}),
	});
	port = await server.listen([0], "127.0.0.1");
});
afterEach(() => server.close());

const origin = () => `http://127.0.0.1:${port}`;
function pair(grant: Pick<StoredDevice, "cameraIds" | "control"> = { control: true }) {
	const token = access.redeem(access.pair(grant).code, "Celular", "127.0.0.1");
	return { cookie: `mlc=${token}`, id: stored[stored.length - 1].id };
}
async function open(cookie: string, id = "sala", headers: Record<string, string> = {}) {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/control?camera=${id}`, { headers: { origin: origin(), cookie, ...headers } });
	const told: string[] = [];
	socket.on("message", (data) => told.push(String(data)));
	socket.on("error", () => {});
	const status = await Promise.race([once(socket, "open").then(() => 101), once(socket, "unexpected-response").then(([, response]) => response.statusCode as number)]);
	return { socket, told, status, say: (message: object) => socket.send(JSON.stringify(message)) };
}
/** With everything about the camera already said. */
async function ready(cookie: string, id = "sala") {
	const session = await open(cookie, id);
	await vi.waitFor(() => expect(session.told.some((text) => text.includes('"talk"'))).toBe(true));
	return session;
}
const move = (x = 0.5, y = 0, zoom = 0) => ({ type: "move", move: { x, y, zoom } satisfies PtzMove });
/** A stop that may have crossed with a movement is sent again. */
const seen = () => log.map(({ what }) => what).filter((what, index, all) => what !== all[index - 1]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("only who has the permission, and only in the cameras of that device", async () => {
	for (const control of [undefined, false]) expect((await open(pair({ control }).cookie)).status).toBe(403);
	// Written by hand or by another version: only `true` counts.
	const odd = pair();
	stored = stored.map((device) => (device.id === odd.id ? { ...device, control: "true" as unknown as boolean } : device));
	expect((await open(odd.cookie)).status).toBe(403);
	const one = pair({ control: true, cameraIds: ["porta"] });
	expect((await open(one.cookie, "sala")).status).toBe(404);
	expect((await open(one.cookie, "porta")).status).toBe(101);
	expect((await open("mlc=x")).status).toBe(401);
	expect((await open(one.cookie, "porta", { origin: "http://outro.example" })).status).toBe(403);
	locked = true;
	expect((await open(one.cookie, "porta")).status).toBe(423);
	expect(asked).toEqual(["porta"]);
});
it("says in the state whether this device may", async () => {
	const state = (cookie: string) =>
		new Promise<{ control: boolean }>((resolve) =>
			request({ host: "127.0.0.1", port, path: "/api/state", headers: { cookie } }, async (response) => {
				let body = "";
				for await (const part of response) body += part;
				expect(response.headers["permissions-policy"]).toBe("camera=(), geolocation=(), microphone=()");
				resolve(JSON.parse(body));
			}).end(),
		);
	expect((await state(pair().cookie)).control).toBe(true);
	expect((await state(pair({}).cookie)).control).toBe(false);
});
it("tells what the camera does, and follows the position of the picture", async () => {
	const { told, say } = await ready(pair().cookie, "porta");
	expect(told.map((text) => JSON.parse(text))).toEqual([
		{ type: "ptz", panTilt: true, zoom: false },
		{ type: "positions", home: true, positions: [{ token: "1", name: "Portão" }] },
		{ type: "talk", state: "none" },
	]);
	expect(told.join()).not.toMatch(/segredo|192\.0\.2|_low/);
	say(move(0.5));
	say({ type: "stop" });
	await vi.waitFor(() => expect(seen()).toEqual(["porta 0 0.5 0", "porta parou"]));
});
it("the camera stops at once when the connection closes, and by itself in 1.5 s when it only goes silent", async () => {
	const { cookie } = pair();
	const first = await ready(cookie);
	first.say(move());
	await vi.waitFor(() => expect(seen()).toHaveLength(1));
	let cut = Date.now();
	first.socket.terminate();
	await vi.waitFor(() => expect(seen()[1]).toBe("sala parou"));
	expect(log[1].at - cut).toBeLessThan(500);
	await wait(50);
	const second = await ready(cookie);
	second.say(move());
	await vi.waitFor(() => expect(seen()).toHaveLength(3));
	cut = Date.now();
	await vi.waitFor(() => expect(seen()[3]).toBe("sala parou"), 2500);
	expect(log[log.length - 1].at - cut).toBeLessThanOrEqual(1600);
});
it("losing the permission, the camera or the access ends the movement and the voice", async () => {
	const endings: ((id: string) => void)[] = [
		(id) => access.change(id, { control: false }),
		(id) => access.change(id, { cameraIds: ["porta"] }),
		(id) => access.revoke(id),
		() => void (locked = true),
	];
	for (const [index, end] of endings.entries()) {
		locked = false;
		log = [];
		const { cookie, id } = pair();
		const { socket, say, told } = await ready(cookie);
		say(move());
		say({ type: "talk" });
		await vi.waitFor(() => expect(told.at(-1)).toContain("open"));
		server.sweep();
		expect(socket.readyState).toBe(WebSocket.OPEN);
		end(id);
		server.sweep();
		await once(socket, "close");
		expect(seen()).toEqual(["sala 0.5 0 0", "sala parou"]);
		expect(speeches[index].ended).toBe(true);
	}
});
it("closing the access stops what was moving", async () => {
	const { say } = await ready(pair().cookie);
	say(move());
	await vi.waitFor(() => expect(seen()).toHaveLength(1));
	await server.close();
	expect(seen()).toEqual(["sala 0.5 0 0", "sala parou"]);
});
it.each([
	"{",
	"[]",
	'{"type":"move"}',
	'{"type":"move","move":{"x":2,"y":0,"zoom":0}}',
	'{"type":"move","move":{"x":0,"y":0,"zoom":0}}',
	'{"type":"save","name":"x"}',
	'{"type":"stop","camera":"porta"}',
	`{"type":"go","position":"${"x".repeat(300)}"}`,
	"x".repeat(5000),
])("%.40s ends the connection, and what was moving stops", async (text) => {
	const { socket, say } = await ready(pair().cookie);
	say(move());
	socket.send(text);
	await once(socket, "close");
	await vi.waitFor(() => expect(seen()).toEqual(["sala 0.5 0 0", "sala parou"]));
});
it("calls the saved positions, after stopping, and never another one", async () => {
	const { say, told } = await ready(pair().cookie);
	say(move());
	say({ type: "go", position: "1" });
	say({ type: "go", position: null });
	await vi.waitFor(() => expect(seen()).toEqual(["sala 0.5 0 0", "sala parou", "ir 1", "ir null"]));
	say({ type: "go", position: "9" });
	await vi.waitFor(() => expect(told.at(-1)).toBe('{"type":"ptz-failed"}'));
});
it("one person leaving does not stop the movement of another", async () => {
	const first = await ready(pair().cookie);
	const second = await ready(pair().cookie);
	first.say(move());
	first.say({ type: "stop" });
	await vi.waitFor(() => expect(seen()).toHaveLength(2));
	second.say(move(-0.5));
	await vi.waitFor(() => expect(seen()).toHaveLength(3));
	first.socket.terminate();
	await wait(100);
	expect(seen()).toHaveLength(3);
});
it("one person speaks at a time, and the sound only goes while it is theirs", async () => {
	const first = await ready(pair().cookie);
	const second = await ready(pair().cookie);
	first.socket.send(Buffer.alloc(320));
	first.say({ type: "talk" });
	await vi.waitFor(() => expect(first.told.at(-1)).toBe('{"type":"talk","state":"open"}'));
	second.say({ type: "talk" });
	await vi.waitFor(() => expect(second.told.at(-1)).toBe('{"type":"talk","state":"busy"}'));
	first.socket.send(Buffer.alloc(320));
	second.socket.send(Buffer.alloc(320));
	await vi.waitFor(() => expect(speeches[0].sound).toBe(320));
	first.say({ type: "quiet" });
	await vi.waitFor(() => expect(speeches[0].ended).toBe(true));
	// What the one that ended still says does not reach the next.
	first.say({ type: "talk" });
	await vi.waitFor(() => expect(speeches).toHaveLength(2));
	speeches[0].heard.ended("ended");
	await wait(50);
	expect(first.told.at(-1)).toBe('{"type":"talk","state":"open"}');
	speeches[1].heard.ended("limit");
	await vi.waitFor(() => expect(first.told.at(-1)).toBe('{"type":"talk","state":"limit"}'));
});
it("does not offer the voice where the camera has no loudspeaker", async () => {
	const { say, told } = await ready(pair().cookie, "porta");
	say({ type: "talk" });
	await wait(50);
	expect(speeches).toEqual([]);
	expect(told.at(-1)).toContain("none");
});
it("does not repeat a refused password until the camera is edited", async () => {
	refuses = "Error: ONVIF SOAP Fault: Sender not Authorized";
	const { cookie } = pair();
	for (let i = 0; i < 3; i++) expect((await ready(cookie)).told[0]).toBe('{"type":"ptz","panTilt":false,"zoom":false}');
	expect(asked).toHaveLength(1);
	// Why is for the house to know.
	expect((await ready(cookie)).told.join()).not.toMatch(/SOAP|Authorized/);
	const edited = (seconds: number) => void (cameras = [camera("sala", { updatedAt: new Date(Date.now() + seconds * 1000).toISOString() })]);
	edited(1);
	refuses = null;
	expect((await ready(cookie)).told[0]).toContain('"panTilt":true');
	admits = false;
	edited(2);
	expect((await ready(cookie)).told[0]).toContain('"panTilt":false');
	expect(asked).toHaveLength(2);
});
it("a phone that came back by another network takes the place of the one it left", async () => {
	const { cookie } = pair();
	const old = await ready(cookie);
	old.say(move());
	await vi.waitFor(() => expect(seen()).toHaveLength(1));
	await ready(cookie);
	await ready(cookie);
	expect(old.socket.readyState).not.toBe(WebSocket.OPEN);
	expect(seen()).toEqual(["sala 0.5 0 0", "sala parou"]);
});
it("who opens together, or again and again, shares one question to the camera", async () => {
	let answer = () => {};
	slow = new Promise((resolve) => (answer = resolve));
	const cookies = Array.from({ length: 10 }, () => pair().cookie);
	const first = await Promise.all(cookies.map((cookie) => open(cookie)));
	for (const { socket } of first.slice(0, 5)) socket.terminate();
	await wait(50);
	const more = await Promise.all(cookies.slice(0, 5).map((cookie) => open(cookie)));
	answer();
	for (const { told } of [...first.slice(5), ...more]) await vi.waitFor(() => expect(told.at(-1)).toContain("ready"));
	expect([asked.length, calls.positions, calls.checks]).toEqual([1, 1, 1]);
	for (let i = 0; i < 10; i++) (await ready(cookies[i])).socket.terminate();
	expect([asked.length, calls.positions, calls.checks]).toEqual([1, 1, 1]);
});
it("nobody waiting anymore, the camera is not even asked", async () => {
	let enter = () => {};
	gate = new Promise((resolve) => (enter = resolve));
	const { socket } = await open(pair().cookie);
	socket.terminate();
	await wait(50);
	enter();
	await wait(50);
	expect([asked.length, calls.checks]).toEqual([0, 0]);
	gate = null;
	await ready(pair().cookie);
	expect(asked).toHaveLength(1);
});
it("a refused password is tried once, also by the other channels of the device and by who opens together", async () => {
	refuses = "Error: ter:NotAuthorized";
	const cookies = Array.from({ length: 8 }, () => pair().cookie);
	await Promise.all(cookies.map((cookie, index) => ready(cookie, index % 2 ? "sala" : "porta")));
	expect(asked).toHaveLength(1);
	// Saving another camera of the device does not count as editing it.
	for (const cookie of cookies) await ready(cookie);
	expect(asked).toHaveLength(1);
});
it("a slow camera has one position on its way and only the newest waiting", async () => {
	const { cookie } = pair();
	const { say } = await ready(cookie);
	let answer = () => {};
	slow = new Promise((resolve) => (answer = resolve));
	for (let i = 0; i < 40; i++) say({ type: "go", position: i < 39 ? "1" : null });
	await wait(100);
	expect(calls.waiting).toBe(1);
	expect(seen()).toEqual(["ir 1"]);
	answer();
	await wait(50);
	expect(seen()).toEqual(["ir 1", "ir null"]);
});
it("too many messages end the connection, and coming back does not start the count again", async () => {
	const { cookie } = pair();
	const { socket, say } = await ready(cookie);
	say(move());
	for (let i = 0; i < 100; i++) say({ type: "stop" });
	await once(socket, "close");
	expect(seen()).toEqual(["sala 0.5 0 0", "sala parou"]);
	expect((await open(cookie)).status).toBe(429);
	// Only that device.
	expect((await open(pair().cookie)).status).toBe(101);
	const voice = await ready(pair().cookie);
	for (let i = 0; i < 1600; i++) voice.socket.send(Buffer.alloc(320));
	await once(voice.socket, "close");
});
