import { expect, it } from "vitest";
import { cameraLayoutSchema, updatePreferencesInputSchema } from "../src/shared/schemas";
import { addToLayout, applyLayoutPreset, swapTilePositions } from "../src/renderer/src/lib/layoutPresets";

const tile = { id: "t", cameraId: "c", x: 0, y: 0, width: 6, height: 4 };
const layout = { id: "l", name: "Casa", columns: 12, rowHeight: 80, tiles: [tile], createdAt: "", updatedAt: "" };

it("a qualidade é guardada no layout, e os backups antigos, sem ela, continuam abrindo", () => {
	expect(cameraLayoutSchema.parse(layout).tiles[0]).toEqual(tile);
	const chosen = { ...layout, tiles: [{ ...tile, quality: "low" as const }] };
	expect(cameraLayoutSchema.parse(chosen).tiles[0].quality).toBe("low");
	expect(() => cameraLayoutSchema.parse({ ...layout, tiles: [{ ...tile, quality: "4k" }] })).toThrow();
});

it("mudar o arranjo não perde a qualidade escolhida", () => {
	const chosen = { ...layout, tiles: [{ ...tile, quality: "low" as const }] };
	const both = addToLayout(chosen, ["d"]);
	expect(both.tiles.map((t) => t.quality)).toEqual(["low", undefined]);
	expect(applyLayoutPreset(both.tiles, "focus").tiles[0].quality).toBe("low");
	expect(swapTilePositions(both.tiles, 0, 1).find((t) => t.cameraId === "c")?.quality).toBe("low");
});

it("dá para desligar o SD em quadros pequenos", () => {
	expect(updatePreferencesInputSchema.parse({ smallTilesInSd: false })).toEqual({ smallTilesInSd: false });
});
