import { type ChildProcess, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTalk, LIMITS } from "../src/server/outside/talk";

interface Speaker {
	url: string;
	log: { open: number; packets: number; bytes: number; refused: number };
	stop(): void;
}
const script = createRequire(import.meta.url);
const { startSpeaker } = script("../scripts/speaker.cjs") as { startSpeaker(options?: object): Promise<Speaker> };
const { startDvr } = script("../scripts/dvr.cjs") as { startDvr(options?: object): Promise<{ port: number; log: { talkPackets: number; logins: number; refused: number }; stop(): void }> };
const { freePort, answers } = script("../scripts/camera.cjs") as { freePort(): Promise<number>; answers(port: number): Promise<boolean> };

/** The real go2rtc, apart from the one of the app. */
let bridge: ChildProcess;
let base: string;
let stops: (() => void)[];
let heard: number[];
let admission: { allowed: boolean; told: (string | null)[]; ended: number };
const camera = (id: string) => ({ id, name: id, orientation: { rotation: 0 as const, mirrored: false }, lowStreamName: id, highStreamName: id });

beforeEach(async () => {
	stops = [];
	heard = [];
	admission = { allowed: true, told: [], ended: 0 };
	const port = await freePort();
	base = `http://127.0.0.1:${port}`;
	const file = process.platform === "win32" ? "go2rtc.exe" : `linux-${process.arch}/go2rtc`;
	bridge = spawn(`resources/go2rtc/${file}`, ["-c", JSON.stringify({ api: { listen: `127.0.0.1:${port}` }, rtsp: { listen: "" }, webrtc: { listen: "" } })], { stdio: "ignore", windowsHide: true });
	await vi.waitFor(async () => expect(await answers(port)).toBe(true), 10_000);
});
afterEach(() => {
	for (const stop of stops) stop();
	bridge.kill();
});
async function register(name: string, source: string) {
	await (await fetch(`${base}/api/streams?${new URLSearchParams({ name, src: source })}`, { method: "PUT" })).text();
	return name;
}
async function speaker(options: object = {}) {
	const own = await startSpeaker({ heard: (sound: Buffer) => heard.push(...sound), ...options });
	stops.push(own.stop);
	await register("camera", own.url.replace("//", "//ana:segredo@"));
	source = own.url.replace("//", "//ana:segredo@");
	return own;
}
/** Holds the camera, and how many times it was opened to speak. */
let slow: Promise<void> | null = null;
let opened = 0;
/** Of the camera in the test. */
let source: string;
function talkOf(target: Parameters<typeof createTalk>[0]["target"] = (stream) => ({ stream, source }), limits = LIMITS) {
	let extras = 0;
	const talk = createTalk({
		target,
		async openExtra(source) {
			opened++;
			await slow;
			return register(`extra_${++extras}`, source);
		},
		closeExtra: async (name) => void (await (await fetch(`${base}/api/streams?src=${name}`, { method: "DELETE" })).text()),
		bridgeUrl: () => base,
		admit: async () =>
			admission.allowed ? { heard: (message) => void admission.told.push(message), end: () => void admission.ended++ } : null,
		limits,
	});
	stops.push(talk.close);
	return talk;
}
/** Speaks as a phone does, in parts of 40 ms. */
function speak(talk: ReturnType<typeof talkOf>, value = 1) {
	const states: string[] = [];
	let sent = 0;
	const speech = talk.start(camera("camera"), { open: () => void states.push("open"), ended: (state) => states.push(state) });
	const timer = setInterval(() => {
		if (states[0] === "open" && states.length === 1) sent += 320;
		speech?.sound(Buffer.alloc(320, value));
	}, 40);
	const quiet = () => clearInterval(timer);
	stops.push(quiet);
	return { states, speech, quiet, sent: () => sent };
}
const streams = async () => (await (await fetch(`${base}/api/streams`)).json()) as Record<string, { producers: { url?: string }[] }>;

it("the camera hears the voice soon, and nothing more after the end", async () => {
	const own = await speaker();
	const talk = talkOf();
	expect(await talk.check(camera("camera"))).toBe(true);
	expect(own.log.packets).toBe(0);
	const { states, speech, sent } = speak(talk, 7);
	const from = Date.now();
	await vi.waitFor(() => expect(heard.length).toBeGreaterThan(8000), 5000);
	// One second of voice in little more than one second.
	expect(Date.now() - from).toBeLessThan(2200);
	expect(new Set(heard)).toEqual(new Set([7]));
	expect(sent() - heard.length).toBeLessThan(4000);
	speech?.end();
	expect(states).toEqual(["open", "ended"]);
	await new Promise((resolve) => setTimeout(resolve, 200));
	const after = own.log.packets;
	await new Promise((resolve) => setTimeout(resolve, 500));
	expect(own.log.packets).toBe(after);
	expect(Object.keys(await streams())).toEqual(["camera"]);
	// Nobody was watching, so nothing stays open in the camera.
	await vi.waitFor(() => expect(own.log.open).toBe(0), 5000);
	expect(admission.ended).toBe(2);
});
it("who starts or stops watching the camera does not end the voice, and the video goes on", async () => {
	const own = await speaker();
	const talk = talkOf();
	const watch = async () => {
		const control = new AbortController();
		let bytes = 0;
		const response = await fetch(`${base}/api/stream.mp4?src=camera`, { signal: control.signal });
		void (async () => {
			for await (const part of response.body ?? []) bytes += part.length;
		})().catch(() => {});
		await vi.waitFor(() => expect(bytes).toBeGreaterThan(2000), 5000);
		return { stop: () => control.abort(), bytes: () => bytes };
	};
	const first = await watch();
	const { states, speech } = speak(talk);
	await vi.waitFor(() => expect(heard.length).toBeGreaterThan(2000), 5000);
	expect(own.log.open).toBe(2);
	const second = await watch();
	first.stop();
	// Another phone opens the same camera.
	expect(await talk.check(camera("camera"))).toBe(true);
	const before = [heard.length, second.bytes()];
	await new Promise((resolve) => setTimeout(resolve, 1000));
	expect(heard.length).toBeGreaterThan(before[0] + 5000);
	expect(second.bytes()).toBeGreaterThan(before[1]);
	second.stop();
	await new Promise((resolve) => setTimeout(resolve, 500));
	expect(states).toEqual(["open"]);
	speech?.end();
	await vi.waitFor(() => expect(own.log.open).toBe(0), 5000);
});
it("one at a time in each camera, and the next one enters right after", async () => {
	await speaker();
	const talk = talkOf();
	const first = speak(talk, 1);
	await vi.waitFor(() => expect(heard.length).toBeGreaterThan(0), 5000);
	expect(talk.start(camera("camera"), { open() {}, ended() {} })).toBeNull();
	first.speech?.end();
	const second = speak(talk, 2);
	expect(second.speech).not.toBeNull();
	await vi.waitFor(() => expect(heard).toContain(2), 5000);
	expect(heard.lastIndexOf(1)).toBeLessThan(heard.indexOf(2));
});
it("ends by itself at the limit, and when the sound stops coming", async () => {
	expect(LIMITS).toEqual({ speech: 120_000, silence: 3000 });
	await speaker();
	const talk = talkOf(undefined, { speech: 1200, silence: 400 });
	const long = speak(talk);
	await vi.waitFor(() => expect(long.states).toEqual(["open", "limit"]), 5000);
	const lost = speak(talk);
	await vi.waitFor(() => expect(lost.states).toEqual(["open"]), 5000);
	lost.quiet();
	await vi.waitFor(() => expect(lost.states).toEqual(["open", "ended"]), 5000);
});
it("giving up before the camera answers leaves nothing behind", async () => {
	const own = await speaker();
	const talk = talkOf();
	const { states, speech } = speak(talk);
	speech?.end();
	expect(states).toEqual(["ended"]);
	await new Promise((resolve) => setTimeout(resolve, 1500));
	expect(states).toEqual(["ended"]);
	expect(heard).toEqual([]);
	expect(own.log.open).toBe(0);
});
it("touching many times with a slow camera leaves only one waiting, and the last one speaks", async () => {
	const own = await speaker();
	const talk = talkOf();
	let answer = () => {};
	slow = new Promise((resolve) => (answer = resolve));
	opened = 0;
	const states: string[] = [];
	for (let i = 0; i < 500; i++) talk.start(camera("camera"), { open: () => void states.push("open"), ended() {} })?.end();
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(opened).toBeLessThanOrEqual(1);
	const last = speak(talk, 5);
	expect(opened).toBeLessThanOrEqual(1);
	slow = null;
	answer();
	await vi.waitFor(() => expect(heard).toContain(5), 5000);
	expect(opened).toBeLessThanOrEqual(2);
	expect(states).toEqual([]);
	last.speech?.end();
	await vi.waitFor(async () => expect(Object.keys(await streams())).toEqual(["camera"]), 5000);
	await vi.waitFor(() => expect(own.log.open).toBe(0), 5000);
});
it("a password refused while speaking is told to the line of the house", async () => {
	await speaker({ refuses: true });
	const { states } = speak(talkOf());
	await vi.waitFor(() => expect(states).toEqual(["failed"]), 5000);
	expect(admission.told[0]).toMatch(/wrong user\/pass/);
});
it("what arrives faster than a voice is thrown away", async () => {
	await speaker();
	const talk = talkOf();
	const { states, speech, quiet } = speak(talk);
	await vi.waitFor(() => expect(states).toEqual(["open"]), 5000);
	quiet();
	for (let i = 0; i < 500; i++) speech?.sound(Buffer.alloc(320, 3));
	await new Promise((resolve) => setTimeout(resolve, 800));
	expect(heard.filter((value) => value === 3).length).toBeLessThanOrEqual(4000);
});
it("speaks in the first channel of a DVR, through a connection only for that", async () => {
	const dvr = await startDvr({ talkback: true });
	stops.push(dvr.stop);
	const talk = talkOf(() => ({ source: `dvrip://admin:segredo@127.0.0.1:${dvr.port}?backchannel=1` }));
	expect(await talk.check(camera("camera"))).toBe(true);
	expect(dvr.log.talkPackets).toBe(0);
	const { speech } = speak(talk);
	await vi.waitFor(() => expect(dvr.log.talkPackets).toBeGreaterThan(5), 5000);
	speech?.end();
	await vi.waitFor(async () => expect(Object.keys(await streams())).toEqual([]), 5000);
});
it("a camera without loudspeaker, or that refuses the password, is said as it is", async () => {
	await speaker({ speaker: false });
	expect(await talkOf().check(camera("camera"))).toBe(false);
	expect(admission.told[0]).toMatch(/codecs not matched/);
	const own = await speaker({ refuses: true });
	expect(await talkOf().check(camera("camera"))).toBe(false);
	expect(admission.told[1]).toMatch(/wrong user\/pass/);
	const { refused } = own.log;
	// The gate closed: nobody asks the camera again.
	admission.allowed = false;
	const talk = talkOf();
	expect(await talk.check(camera("camera"))).toBe(false);
	const { states } = speak(talk);
	await vi.waitFor(() => expect(states).toEqual(["failed"]));
	expect(own.log.refused).toBe(refused);
	expect(await talkOf(() => null).check(camera("camera"))).toBe(false);
});
it("gives the sound to nobody else", async () => {
	await speaker();
	const talk = talkOf();
	const { states } = speak(talk);
	await vi.waitFor(() => expect(states).toEqual(["open"]), 5000);
	const address = Object.values(await streams()).flatMap(({ producers }) => producers).map(({ url }) => url).find((url) => url?.startsWith("http://127.0.0.1:"));
	expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[\w-]{43}$/);
	// Even with the key, it is delivered only once.
	expect((await fetch(String(address))).status).toBe(404);
	expect((await fetch(new URL("/", address))).status).toBe(404);
});
