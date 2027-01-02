import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain script of the remote page
import { aLaw, createEncoder, createVoice } from "../src/main/remote/page/microphone.js";
// @ts-expect-error plain script of the remote page
import { createHold } from "../src/main/remote/page/view.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const left = { x: -0.5, y: 0, zoom: 0 };

it("a touch moves for a moment, and holding goes on until it is released", () => {
	const sent: unknown[] = [];
	const hold = createHold((move: unknown, renewal?: boolean) => sent.push(renewal ? "again" : move));
	hold.start(left);
	vi.advanceTimersByTime(40);
	hold.release();
	expect(hold.moving()).toBe(true);
	vi.advanceTimersByTime(259);
	expect(sent).toEqual([left]);
	vi.advanceTimersByTime(1);
	expect(sent).toEqual([left, null]);
	hold.start(left);
	vi.advanceTimersByTime(1600);
	hold.release();
	// The finger says it more than once: up, lost and out of focus.
	hold.release();
	vi.advanceTimersByTime(5000);
	expect(sent.slice(2)).toEqual([left, "again", "again", "again", null]);
	expect(hold.moving()).toBe(false);
});
it("losing the page stops at once, and nothing is sent when nothing moves", () => {
	const sent: unknown[] = [];
	const hold = createHold((move: unknown) => sent.push(move));
	hold.stop();
	hold.release();
	hold.start(left);
	hold.stop();
	vi.advanceTimersByTime(5000);
	expect(sent).toEqual([left, null]);
});

/** From the recommendation G.711, to check the other way around. */
function fromALaw(byte: number) {
	const value = byte ^ 0x55;
	const exponent = (value >> 4) & 7;
	const mantissa = value & 15;
	const level = exponent ? ((mantissa << 4) + 0x108) << (exponent - 1) : (mantissa << 4) + 8;
	return value & 0x80 ? level : -level;
}
it("writes A-law that can be heard back", () => {
	expect(aLaw(0)).toBe(0xd5);
	for (let value = -1; value <= 1; value += 0.001) {
		const level = value * 32767;
		expect(Math.abs(fromALaw(aLaw(value)) - level)).toBeLessThanOrEqual(Math.max(16, Math.abs(level) / 30));
	}
	expect(fromALaw(aLaw(9))).toBe(fromALaw(aLaw(1)));
});
it.each([48_000, 44_100, 16_000, 8000])("turns %i samples a second into 8000, in parts of 40 ms", (rate) => {
	const parts: Uint8Array[] = [];
	const encode = createEncoder(rate, (part: Uint8Array) => parts.push(part));
	const tone = Float32Array.from({ length: rate }, (_, index) => 0.5 * Math.sin((2 * Math.PI * 440 * index) / rate));
	// The browser gives 128 at a time.
	for (let at = 0; at < tone.length; at += 128) encode(tone.subarray(at, at + 128));
	expect(parts.length).toBeGreaterThanOrEqual(24);
	expect(parts.length).toBeLessThanOrEqual(25);
	expect(parts.every(({ length }) => length === 320)).toBe(true);
	const heard = parts.flatMap((part) => [...part].map(fromALaw));
	const rises = heard.filter((level, index) => index > 0 && heard[index - 1] < 0 && level >= 0).length;
	expect(Math.abs((rises * 8000) / heard.length - 440)).toBeLessThan(6);
	expect(Math.max(...heard)).toBeGreaterThan(15_000);
});

describe("the microphone", () => {
	const deferred = <T>() => Promise.withResolvers<T>();
	let asked: ReturnType<typeof deferred<unknown>>;
	let loaded: ReturnType<typeof deferred<void>>;
	let contexts: { close: ReturnType<typeof vi.fn> }[];
	let track: { stop: ReturnType<typeof vi.fn>; addEventListener(name: string, heard: () => void): void };
	let unplug: () => void;
	const told = { opened: vi.fn(), part: vi.fn(), failed: vi.fn() };
	const settle = () => vi.advanceTimersByTimeAsync(0);
	const give = () => asked.resolve({ getTracks: () => [track] });
	beforeEach(() => {
		vi.clearAllMocks();
		asked = deferred();
		loaded = deferred();
		contexts = [];
		track = { stop: vi.fn(), addEventListener: (_, heard) => (unplug = heard) };
		const node = { connect: () => node, port: {} };
		vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => asked.promise } });
		vi.stubGlobal("AudioContext", class {
			audioWorklet = { addModule: () => loaded.promise };
			close = vi.fn(async () => {});
			resume = async () => {};
			createMediaStreamSource = () => node;
			constructor() {
				contexts.push(this);
			}
		});
		for (const name of ["BiquadFilterNode", "AudioWorkletNode"]) vi.stubGlobal(name, function () { return node; });
	});
	afterEach(() => vi.unstubAllGlobals());

	it("closes the one that arrives after the script of the sound failed", async () => {
		const voice = createVoice(told);
		void voice.start();
		loaded.reject(new Error("no network"));
		await settle();
		expect(told.failed).toHaveBeenCalledOnce();
		give();
		await settle();
		expect(track.stop).toHaveBeenCalledOnce();
		expect(told.opened).not.toHaveBeenCalled();
		expect(contexts[0].close).toHaveBeenCalledOnce();
	});
	it.each(["before", "after", "never"])("closes the one allowed after the finger went up, with the script loaded %s", async (script) => {
		const voice = createVoice(told);
		void voice.start();
		if (script === "before") loaded.resolve();
		await settle();
		voice.stop();
		give();
		await settle();
		expect(track.stop).toHaveBeenCalledOnce();
		if (script === "after") loaded.resolve();
		else loaded.reject(new Error("no network"));
		await settle();
		expect(told.opened).not.toHaveBeenCalled();
		expect(told.failed).not.toHaveBeenCalled();
	});
	it("closes it when the finger goes up, or the script fails, with the microphone already open", async () => {
		const voice = createVoice(told);
		void voice.start();
		give();
		await settle();
		expect(track.stop).not.toHaveBeenCalled();
		voice.stop();
		expect(track.stop).toHaveBeenCalledOnce();
		void voice.start();
		await settle();
		loaded.reject(new Error("no network"));
		await settle();
		expect(track.stop).toHaveBeenCalledTimes(2);
		expect(told.failed).toHaveBeenCalledOnce();
	});
	it("a new touch closes the one of the touch before, and a refusal opens nothing", async () => {
		const voice = createVoice(told);
		void voice.start();
		const first = asked;
		asked = deferred();
		void voice.start();
		first.resolve({ getTracks: () => [track] });
		await settle();
		expect(track.stop).toHaveBeenCalledOnce();
		asked.reject(Object.assign(new Error("no"), { name: "NotAllowedError" }));
		await settle();
		expect(told.failed).toHaveBeenCalledWith(expect.objectContaining({ name: "NotAllowedError" }));
		expect(contexts.every(({ close }) => close.mock.calls.length === 1)).toBe(true);
	});
	it("opens with both, and says when the microphone goes away", async () => {
		const voice = createVoice(told);
		void voice.start();
		give();
		loaded.resolve();
		await settle();
		expect(told.opened).toHaveBeenCalledOnce();
		unplug();
		expect(told.failed).toHaveBeenCalledOnce();
		voice.stop();
		unplug();
		expect(told.failed).toHaveBeenCalledOnce();
		expect(track.stop).toHaveBeenCalledOnce();
	});
});
