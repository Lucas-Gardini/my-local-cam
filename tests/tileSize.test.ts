import { expect, it } from "vitest";
import type { CameraLayout } from "../src/shared/layout.types";
import { smallTiles } from "../src/renderer/src/lib/tileSize";
import { applyLayoutPreset, type LayoutPreset } from "../src/renderer/src/lib/layoutPresets";

function layout(count: number, preset: LayoutPreset): CameraLayout {
	const tiles = Array.from({ length: count }, (_, i) => ({ id: `t${i}`, cameraId: `c${i}`, x: 0, y: i, width: 1, height: 1 }));
	return { id: "l", name: "l", rowHeight: 80, createdAt: "", updatedAt: "", ...applyLayoutPreset(tiles, preset) };
}
const fullHd = { width: 1836, height: 1020, scale: 1 };
const small = (value: CameraLayout, area = fullHd, before = new Set<string>()) => [...smallTiles(value, area, before)];

it("em Full HD, até nove câmeras continuam em HD e dezesseis passam para SD", () => {
	for (const count of [1, 4, 6, 9]) expect(small(layout(count, "grid"))).toEqual([]);
	expect(small(layout(16, "grid"))).toHaveLength(16);
});

it("no Foco, só as pequenas passam para SD", () => {
	const focus = layout(6, "focus");
	expect(small(focus, { width: 1200, height: 700, scale: 1 })).toEqual(["t1", "t2", "t3", "t4", "t5"]);
});

it("conta os pixels de verdade em telas com escala", () => {
	expect(small(layout(16, "grid"), { ...fullHd, scale: 1.5 })).toEqual([]);
});

it("não fica alternando perto do limite", () => {
	const one = { ...layout(1, "grid"), tiles: [{ id: "t0", cameraId: "c0", x: 0, y: 0, width: 1, height: 1 }] };
	const at = (width: number, before: string[] = []) => small(one, { width, height: 200, scale: 1 }, new Set(before));
	expect(at(470)).toEqual(["t0"]);
	expect(at(520)).toEqual([]);
	expect(at(520, ["t0"])).toEqual(["t0"]);
	expect(at(570, ["t0"])).toEqual([]);
});
