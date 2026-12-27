import { expect, it } from "vitest";
import { placeMain } from "../src/main/windowPlacement";

const screen = (x: number, y: number, width: number, height: number) => ({
	bounds: { x, y, width, height },
	workArea: { x, y, width, height: height - 40 },
});
const main = screen(0, 0, 1920, 1080);
const second = screen(1920, 0, 1920, 1080);
const size = { width: 1280, height: 800 };

it("mantém a posição salva em um monitor conectado", () => {
	const saved = { x: 2000, y: 100, ...size };
	expect(placeMain(saved, [main, second], main)).toEqual(saved);
});

it("centraliza no principal quando o monitor usado some", () => {
	expect(placeMain({ x: 2000, y: 100, ...size }, [main], main)).toEqual({ x: 320, y: 120, ...size });
});

it("não mexe em uma janela entre dois monitores nem em uma maximizada", () => {
	const between = { x: 1300, y: 100, ...size };
	expect(placeMain(between, [main, second], main)).toEqual(between);
	const maximized = { x: 1912, y: -8, width: 1936, height: 1056 };
	expect(placeMain(maximized, [main, second], main)).toEqual(maximized);
});

it("traz de volta uma janela com a barra de título fora do alcance", () => {
	expect(placeMain({ x: 1900, y: 100, ...size }, [main], main)).toEqual({ x: 640, y: 100, ...size });
	expect(placeMain({ x: 100, y: -500, ...size }, [main], main)).toEqual({ x: 100, y: 0, ...size });
});

it("encolhe a janela que não cabe no monitor que sobrou", () => {
	const small = screen(0, 0, 1366, 768);
	expect(placeMain({ x: 2000, y: 0, width: 1900, height: 1000 }, [small], small)).toEqual({
		x: 0,
		y: 0,
		width: 1366,
		height: 728,
	});
});
