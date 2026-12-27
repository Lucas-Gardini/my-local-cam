import { describe, expect, it } from "vitest";
import type { CameraLayoutTile } from "../src/shared/layout.types";
import {
	addToLayout,
	applyLayoutPreset,
	detectLayoutPreset,
	swapTilePositions,
} from "../src/renderer/src/lib/layoutPresets";

const tiles: CameraLayoutTile[] = [
	{ id: "t1", cameraId: "c1", x: 0, y: 0, width: 6, height: 4 },
	{ id: "t2", cameraId: "c2", x: 6, y: 0, width: 6, height: 4 },
	{ id: "t3", cameraId: "c3", x: 0, y: 4, width: 6, height: 4 },
	{ id: "t4", cameraId: "c4", x: 6, y: 4, width: 6, height: 4 },
];

describe("layoutPresets", () => {
	it("arranges and detects focus preset with first camera featured", () => {
		const focus = applyLayoutPreset(tiles, "focus");
		expect(focus.columns).toBe(12);
		expect(focus.tiles[0]).toMatchObject({ id: "t1", x: 0, y: 0, width: 8, height: 12 });
		expect(focus.tiles[1]).toMatchObject({ id: "t2", x: 8, y: 0, width: 4, height: 4 });
		expect(focus.tiles[2]).toMatchObject({ id: "t3", x: 8, y: 4, width: 4, height: 4 });
		expect(focus.tiles[3]).toMatchObject({ id: "t4", x: 8, y: 8, width: 4, height: 4 });
		expect(detectLayoutPreset(focus.tiles, focus.columns)).toBe("focus");
	});

	it("arranges and detects balanced grid preset", () => {
		const grid = applyLayoutPreset(tiles, "grid");
		expect(grid.columns).toBe(2);
		expect(grid.tiles.map((t) => [t.x, t.y, t.width])).toEqual([
			[0, 0, 1],
			[1, 0, 1],
			[0, 6, 1],
			[1, 6, 1],
		]);
		expect(detectLayoutPreset(grid.tiles, grid.columns)).toBe("grid");
	});

	it("arranges and detects strip preset", () => {
		const strip = applyLayoutPreset(tiles, "strip");
		expect(strip.columns).toBe(4);
		expect(strip.tiles.map((t) => t.x)).toEqual([0, 1, 2, 3]);
		expect(detectLayoutPreset(strip.tiles, strip.columns)).toBe("strip");
	});

	it("swaps tile positions to reorder featured camera in focus mode", () => {
		const focus = applyLayoutPreset(tiles, "focus");
		const swapped = swapTilePositions(focus.tiles, 0, 2);
		const t3 = swapped.find((t) => t.id === "t3");
		const t1 = swapped.find((t) => t.id === "t1");
		expect(t3).toMatchObject({ x: 0, y: 0, width: 8, height: 12 });
		expect(t1).toMatchObject({ x: 8, y: 4, width: 4, height: 4 });
	});
});

describe("addToLayout", () => {
	const base = { id: "l", name: "L", rowHeight: 80, createdAt: "", updatedAt: "" };

	it("coloca as primeiras câmeras em grade", () => {
		const next = addToLayout({ ...base, columns: 12, tiles: [] }, ["a", "b", "c"]);
		expect(next.tiles.map((tile) => tile.cameraId)).toEqual(["a", "b", "c"]);
		expect(detectLayoutPreset(next.tiles, next.columns)).toBe("grid");
	});

	it("mantém a composição que o layout já usa", () => {
		const focus = applyLayoutPreset(addToLayout({ ...base, columns: 12, tiles: [] }, ["a", "b", "c"]).tiles, "focus");
		const next = addToLayout({ ...base, ...focus }, ["d"]);
		expect(detectLayoutPreset(next.tiles, next.columns)).toBe("focus");
		expect(next.tiles).toHaveLength(4);
	});

	it("em um layout livre, põe embaixo sem mexer no resto", () => {
		const tiles = [{ id: "t", cameraId: "a", x: 3, y: 1, width: 5, height: 3 }];
		const next = addToLayout({ ...base, columns: 12, tiles }, ["b", "c"]);
		expect(next.tiles[0]).toEqual(tiles[0]);
		expect(next.tiles.slice(1).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([
			[0, 4, 6, 4],
			[6, 4, 6, 4],
		]);
	});

	it("não repete uma câmera que já está no layout", () => {
		const layout = addToLayout({ ...base, columns: 12, tiles: [] }, ["a"]);
		expect(addToLayout(layout, ["a"])).toBe(layout);
		expect(addToLayout(layout, ["a", "b", "b"]).tiles).toHaveLength(2);
	});
});
