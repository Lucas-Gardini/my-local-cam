import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bindPtz, keysMove, stickMove, VECTORS } from "../src/renderer/src/lib/ptz";
import type { PtzMove } from "@shared/camera.types";

const { up, left, out } = VECTORS;
let sent: (PtzMove | null)[];
let target: EventTarget;
const bind = (send = async (move: PtzMove | null) => void sent.push(move), failed = () => {}) => bindPtz(target, send, failed);
beforeEach(() => {
	vi.useFakeTimers();
	sent = [];
	target = new EventTarget();
});
afterEach(() => vi.useRealTimers());

it("interrompe movimento ao perder o foco, soltar e desmontar", () => {
	const ptz = bind();
	ptz.move(up);
	target.dispatchEvent(new Event("blur"));
	ptz.stop();
	ptz.move(left);
	ptz.stop();
	ptz.move(out);
	ptz.dispose();
	expect(sent).toEqual([up, null, left, null, out, null]);
});
it("segurar renova o movimento, e soltar acaba com a renovação", async () => {
	const ptz = bind();
	ptz.move(up);
	await vi.advanceTimersByTimeAsync(1600);
	expect(sent).toEqual([up, up, up, up]);
	ptz.stop();
	await vi.advanceTimersByTimeAsync(5000);
	expect(sent).toHaveLength(5);
});
it("não acumula pedidos quando a câmera demora", async () => {
	const ptz = bind((move) => {
		sent.push(move);
		return new Promise(() => {});
	});
	ptz.move(up);
	await vi.advanceTimersByTimeAsync(3000);
	expect(sent).toEqual([up]);
	ptz.move(left);
	expect(sent).toEqual([up, left]);
	ptz.stop();
	expect(sent.at(-1)).toBeNull();
});
it("uma falha avisa e não insiste", async () => {
	const failed = vi.fn();
	const ptz = bind(async (move) => {
		sent.push(move);
		throw new Error("não");
	}, failed);
	ptz.move(up);
	await vi.advanceTimersByTimeAsync(3000);
	expect(sent).toEqual([up]);
	expect(failed).toHaveBeenCalledTimes(1);
});
it("soma as teclas apertadas, e as opostas se anulam", () => {
	expect(keysMove(new Set(["ArrowUp"]))).toEqual(up);
	expect(keysMove(new Set(["ArrowUp", "ArrowLeft"]))).toEqual({ x: -1, y: 1, zoom: 0 });
	expect(keysMove(new Set(["PageDown"]))).toEqual(out);
	expect(keysMove(new Set(["ArrowLeft", "ArrowRight"]))).toBeNull();
	expect(keysMove(new Set(["a"]))).toBeNull();
	expect(keysMove(new Set())).toBeNull();
});
it("lê o analógico e os gatilhos, sem tremer no centro", () => {
	const pad = (axes: number[], triggers = [0, 0]) => ({ axes, buttons: [0, 0, 0, 0, 0, 0, ...triggers].map((value) => ({ value })) });
	expect(stickMove(pad([0.1, -0.15]))).toBeNull();
	expect(stickMove(pad([1, 0]))).toEqual({ x: 1, y: 0, zoom: 0 });
	// Pushing the stick up is a negative number.
	expect(stickMove(pad([0, -1]))).toEqual(up);
	const half = stickMove(pad([0.6, 0]));
	expect(half?.x).toBeGreaterThan(0.3);
	expect(half?.x).toBeLessThan(0.6);
	expect(stickMove(pad([0, 0], [0, 1]))).toEqual(VECTORS.in);
	expect(stickMove(pad([0, 0], [1, 0]))).toEqual(out);
	expect(stickMove({ axes: [], buttons: [] })).toBeNull();
});
