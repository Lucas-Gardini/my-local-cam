import { expect, it, vi } from "vitest";
// @ts-expect-error plain script of the remote page
import { arrange, clampZoom, clock, createPatience, holdBack, neighbor, panZoom, shiftDay, swipe, zoomPicture } from "../src/main/remote/page/view.js";

const tile = (camera: string, x: number, y: number, width: number, height: number) => ({ camera, x, y, width, height });

it("holds the start of the video in order, and never without end", () => {
	const delivered: number[] = [];
	const line = holdBack(10);
	expect(line.add(() => delivered.push(1), 6)).toBe(true);
	expect(line.add(() => delivered.push(2), 4)).toBe(true);
	line.release();
	expect(delivered).toEqual([1, 2]);
	const full = holdBack(10);
	full.add(() => delivered.push(3), 6);
	expect(full.add(() => delivered.push(4), 5)).toBe(false);
	full.release();
	expect(delivered).toEqual([1, 2]);
});
it("mantém a disposição do layout, na ordem de leitura", () => {
	expect(arrange([tile("b", 6, 0, 6, 4), tile("a", 0, 0, 6, 4), tile("c", 0, 4, 12, 2)])).toEqual({
		columns: 12, rows: 6,
		tiles: [tile("a", 0, 0, 6, 4), tile("b", 6, 0, 6, 4), tile("c", 0, 4, 12, 2)],
	});
});
it("fecha o buraco das câmeras que o aparelho não vê", () => {
	// The first column and the second row belonged to a camera that is not allowed here.
	expect(arrange([tile("a", 6, 0, 6, 4), tile("b", 6, 8, 6, 4)])).toEqual({
		columns: 6, rows: 8, tiles: [tile("a", 0, 0, 6, 4), tile("b", 0, 4, 6, 4)],
	});
	expect(arrange([])).toEqual({ columns: 0, rows: 0, tiles: [] });
});
it("amplia no ponto dos dedos e não deixa a imagem sair da tela", () => {
	const size = { width: 400, height: 200 };
	const none = { scale: 1, x: 0, y: 0 };
	expect(zoomPicture(none, 2, { x: 100, y: 50 }, size)).toEqual({ scale: 2, x: -100, y: -50 });
	expect(zoomPicture(none, 100, { x: 0, y: 0 }, size).scale).toBe(8);
	expect(zoomPicture({ scale: 2, x: -100, y: -50 }, 0.1, { x: 0, y: 0 }, size)).toEqual(none);
	expect(panZoom({ scale: 2, x: -100, y: -50 }, 500, -500, size)).toEqual({ scale: 2, x: 0, y: -200 });
	expect(clampZoom({ scale: 2, x: -900, y: 0 }, size)).toEqual({ scale: 2, x: -400, y: 0 });
});
it("só um gesto claro para o lado troca de câmera", () => {
	expect(swipe(-120, 10)).toBe(1);
	expect(swipe(120, -10)).toBe(-1);
	expect(swipe(-30, 0)).toBe(0);
	expect(swipe(-120, 90)).toBe(0);
});
it("depois da última vem a primeira, e quem sumiu começa do início", () => {
	expect(neighbor(["a", "b", "c"], "c", 1)).toBe("a");
	expect(neighbor(["a", "b", "c"], "a", -1)).toBe("c");
	expect(neighbor(["a", "b"], "x", 1)).toBe("a");
	expect(neighbor([], "x", 1)).toBeUndefined();
});

it("shows the time, and goes from day to day through the end of a month", () => {
	expect([clock(0), clock(36_309.9)]).toEqual(["00:00:00", "10:05:09"]);
	expect([shiftDay("2026-12-31", 1), shiftDay("2027-01-01", -1), shiftDay("2028-02-28", 1)]).toEqual(["2027-01-01", "2026-12-31", "2028-02-29"]);
});

it("says that a video is slow only after a while, and forgets it when the video goes on", () => {
	vi.useFakeTimers();
	try {
		const changed = vi.fn();
		const patience = createPatience(changed, { soon: 600, long: 5000 });
		patience.wait(true);
		vi.advanceTimersByTime(500);
		patience.wait(false);
		vi.advanceTimersByTime(10_000);
		expect([patience.stage(), changed.mock.calls.length]).toEqual([0, 0]);
		patience.wait(true);
		vi.advanceTimersByTime(600);
		expect(patience.stage()).toBe(1);
		// Still the same wait.
		patience.wait(true);
		vi.advanceTimersByTime(4400);
		expect([patience.stage(), changed.mock.calls.length]).toEqual([2, 2]);
		patience.wait(false);
		expect(patience.stage()).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		vi.useRealTimers();
	}
});
