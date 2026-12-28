import { expect, it } from "vitest";
import type { CameraLayoutTile } from "../src/shared/layout.types";
import { changeTile } from "../src/renderer/src/lib/tileKeys";

const tile = (id: string, x: number, y: number, width: number, height: number): CameraLayoutTile => ({
	id,
	cameraId: `c-${id}`,
	x,
	y,
	width,
	height,
});
const place = (tiles: CameraLayoutTile[] | null, id: string) => {
	const found = tiles?.find((entry) => entry.id === id);
	return found && [found.x, found.y, found.width, found.height];
};
const pair = [tile("a", 0, 0, 6, 4), tile("b", 6, 0, 6, 4)];
const stack = [tile("a", 0, 0, 6, 4), tile("b", 0, 4, 6, 3), tile("c", 0, 7, 6, 2)];

it("move para o lado sem sair da grade", () => {
	expect(place(changeTile([tile("a", 0, 0, 6, 4)], 12, "a", "ArrowRight", false), "a")).toEqual([1, 0, 6, 4]);
	expect(changeTile(pair, 12, "a", "ArrowLeft", false)).toBeNull();
	expect(changeTile(pair, 12, "b", "ArrowRight", false)).toBeNull();
});

it("uma seta para baixo ou para cima já passa pela câmera vizinha", () => {
	const down = changeTile(stack, 12, "a", "ArrowDown", false);
	expect(place(down, "b")).toEqual([0, 0, 6, 3]);
	expect(place(down, "a")).toEqual([0, 3, 6, 4]);
	const up = changeTile(stack, 12, "c", "ArrowUp", false);
	expect(place(up, "c")?.[1]).toBeLessThan(7);
	expect(changeTile(stack, 12, "a", "ArrowUp", false)).toBeNull();
	expect(changeTile(stack, 12, "c", "ArrowDown", false)).toBeNull();
});

it("com Shift muda o tamanho e empurra as outras, sem sobrepor", () => {
	const wider = changeTile(pair, 12, "a", "ArrowRight", true);
	expect(place(wider, "a")).toEqual([0, 0, 7, 4]);
	expect(place(wider, "b")).toEqual([6, 4, 6, 4]);
	expect(place(changeTile(pair, 12, "a", "ArrowDown", true), "a")).toEqual([0, 0, 6, 5]);
	expect(place(changeTile(pair, 12, "a", "ArrowUp", true), "a")).toEqual([0, 0, 6, 3]);
	expect(changeTile(pair, 12, "b", "ArrowRight", true)).toBeNull();
	expect(changeTile([tile("a", 0, 0, 1, 1)], 12, "a", "ArrowLeft", true)).toBeNull();
	expect(changeTile([tile("a", 0, 0, 1, 1)], 12, "a", "ArrowUp", true)).toBeNull();
});

it("mantém a qualidade escolhida e não altera a lista recebida", () => {
	const tiles = [{ ...pair[0], quality: "low" as const }, pair[1]];
	const before = structuredClone(tiles);
	expect(changeTile(tiles, 12, "a", "ArrowDown", true)?.[0].quality).toBe("low");
	expect(tiles).toEqual(before);
});

it("ignora outras teclas e câmeras desconhecidas", () => {
	expect(changeTile(pair, 12, "a", "Enter", false)).toBeNull();
	expect(changeTile(pair, 12, "x", "ArrowRight", false)).toBeNull();
});
