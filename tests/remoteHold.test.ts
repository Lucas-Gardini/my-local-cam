import { afterEach, beforeEach, expect, it, vi } from "vitest";
// @ts-expect-error plain script of the remote page
import { aLaw, createEncoder } from "../src/main/remote/page/microphone.js";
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
