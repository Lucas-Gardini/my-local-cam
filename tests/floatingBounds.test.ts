import { expect, it } from "vitest";
import { placeFloating } from "../src/main/floating/floatingBounds";

const screen = (x: number, y: number, width: number, height: number) => ({
	bounds: { x, y, width, height },
	workArea: { x, y, width, height: height - 40 },
});
const main = screen(0, 0, 1920, 1080);
const second = screen(1920, 0, 1280, 720);

it("abre no canto superior direito do monitor principal na primeira vez", () => {
	expect(placeFloating(undefined, [second, main], main)).toEqual({ x: 1512, y: 24, width: 384, height: 216 });
});

it("mantém a posição salva, mesmo em outro monitor", () => {
	const saved = { x: 2000, y: 100, width: 400, height: 300 };
	expect(placeFloating(saved, [main, second], main)).toEqual(saved);
});

it("volta para o canto do monitor principal quando o monitor usado some", () => {
	const saved = { x: 2000, y: 100, width: 400, height: 300 };
	expect(placeFloating(saved, [main], main)).toEqual({ x: 1496, y: 24, width: 400, height: 300 });
});

it("traz para dentro uma janela parcialmente fora da tela", () => {
	const saved = { x: 1800, y: 1000, width: 400, height: 300 };
	expect(placeFloating(saved, [main], main)).toEqual({ x: 1520, y: 780, width: 400, height: 300 });
});

it("encolhe uma janela maior que a tela", () => {
	const saved = { x: 0, y: 0, width: 4000, height: 3000 };
	expect(placeFloating(saved, [second], second)).toEqual({ x: 1920, y: 0, width: 1280, height: 720 });
});
