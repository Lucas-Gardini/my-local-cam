import { expect, it } from "vitest";
import {
	type Frame,
	formatZoom,
	NO_ZOOM,
	pan,
	settle,
	visibleRect,
	zoomAt,
} from "../src/renderer/src/lib/zoom";

const cover: Frame = { width: 800, height: 400, videoWidth: 1600, videoHeight: 1200, fit: "cover" };
const contain: Frame = { ...cover, fit: "contain" };

it("aproxima mantendo parado o ponto sob o cursor", () => {
	const before = zoomAt(NO_ZOOM, 2, { x: 600, y: 100 }, cover);
	const after = zoomAt(before, 1.5, { x: 200, y: 300 }, cover);
	const under = (v: typeof before) => (200 - v.x * 800) / v.scale;
	expect(after.scale).toBe(3);
	expect(under(after)).toBeCloseTo(under(before));
});

it("limita entre 1× e 8× e volta exatamente ao normal", () => {
	expect(zoomAt(NO_ZOOM, 100, { x: 0, y: 0 }, cover).scale).toBe(8);
	const zoomed = zoomAt(NO_ZOOM, 3, { x: 700, y: 300 }, cover);
	expect(zoomAt(zoomed, 0.01, { x: 10, y: 10 }, cover)).toEqual(NO_ZOOM);
});

it("não deixa a imagem sair da área ao arrastar", () => {
	const zoomed = zoomAt(NO_ZOOM, 2, { x: 400, y: 200 }, cover);
	expect(pan(zoomed, 5000, 5000, cover)).toMatchObject({ x: 0, y: 0 });
	expect(pan(zoomed, -5000, -5000, cover)).toMatchObject({ x: -1, y: -1 });
	expect(pan(NO_ZOOM, 50, 50, cover)).toEqual(NO_ZOOM);
});

it("em Exibir inteira, centraliza enquanto sobra barra e depois para na borda da imagem", () => {
	// The image is 533 px wide in an 800 px area.
	const small = pan(zoomAt(NO_ZOOM, 1.2, { x: 0, y: 0 }, contain), 5000, 0, contain);
	expect(small.x * 800).toBeCloseTo((800 - 960) / 2);
	const big = pan(zoomAt(NO_ZOOM, 3, { x: 400, y: 200 }, contain), 5000, 0, contain);
	expect(big.x * 800 + 3 * ((800 - 1600 / 3) / 2)).toBeCloseTo(0);
});

it("reajusta a posição quando a área ou o enquadramento muda", () => {
	const corner = pan(zoomAt(NO_ZOOM, 3, { x: 0, y: 0 }, cover), 5000, 5000, cover);
	const settled = settle(corner, contain);
	expect(settled.x).toBeLessThan(0);
	expect(settle(settled, contain)).toBe(settled);
});

it("sem zoom, a captura guarda o quadro inteiro", () => {
	expect(visibleRect(NO_ZOOM, cover)).toEqual({ x: 0, y: 0, width: 1600, height: 1200 });
});

it("com zoom, a captura guarda só a parte visível", () => {
	const view = zoomAt(NO_ZOOM, 2, { x: 0, y: 0 }, cover);
	// Preencher shows 1600x800 of the frame, cropping 200 px at the top. Half of it is visible.
	expect(visibleRect(view, cover)).toEqual({ x: 0, y: 200, width: 800, height: 400 });
	const fit = zoomAt(NO_ZOOM, 1.2, { x: 400, y: 200 }, contain);
	expect(visibleRect(fit, contain)).toEqual({ x: 0, y: 100, width: 1600, height: 1000 });
});

it("mostra o zoom com vírgula", () => {
	expect(formatZoom(2.52)).toBe("2,5×");
	expect(formatZoom(3)).toBe("3×");
});
