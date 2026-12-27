import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";

export type LayoutPreset = "focus" | "grid" | "strip";

function gridColumnsFor(count: number): number {
	if (count <= 1) return 1;
	if (count <= 2) return 2;
	if (count <= 4) return 2;
	if (count <= 6) return 3;
	if (count <= 9) return 3;
	if (count <= 12) return 4;
	if (count <= 16) return 4;
	return Math.ceil(Math.sqrt(count));
}

export function sortTilesByReadingOrder(tiles: CameraLayoutTile[]): CameraLayoutTile[] {
	return [...tiles].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
}

export function applyLayoutPreset(
	tiles: CameraLayoutTile[],
	preset: LayoutPreset,
): { columns: number; tiles: CameraLayoutTile[] } {
	if (tiles.length === 0) {
		return { columns: preset === "strip" ? 1 : 12, tiles: [] };
	}

	const ordered = sortTilesByReadingOrder(tiles);

	if (preset === "strip") {
		const count = ordered.length;
		return {
			columns: count,
			tiles: ordered.map((tile, index) => ({
				...tile,
				x: index,
				y: 0,
				width: 1,
				height: 12,
			})),
		};
	}

	if (preset === "grid") {
		const cols = gridColumnsFor(ordered.length);
		const rows = Math.ceil(ordered.length / cols);
		const tileHeight = Math.max(2, Math.round(12 / rows));
		return {
			columns: cols,
			tiles: ordered.map((tile, index) => ({
				...tile,
				x: index % cols,
				y: Math.floor(index / cols) * tileHeight,
				width: 1,
				height: tileHeight,
			})),
		};
	}

	// focus preset: first tile takes 8/12 columns, remaining stack in 4/12 right column
	if (ordered.length === 1) {
		return {
			columns: 12,
			tiles: [{ ...ordered[0], x: 0, y: 0, width: 12, height: 12 }],
		};
	}

	const sideCount = ordered.length - 1;
	const unitHeight = 4;
	const totalHeight = sideCount * unitHeight;

	return {
		columns: 12,
		tiles: ordered.map((tile, index) => {
			if (index === 0) {
				return { ...tile, x: 0, y: 0, width: 8, height: totalHeight };
			}
			return {
				...tile,
				x: 8,
				y: (index - 1) * unitHeight,
				width: 4,
				height: unitHeight,
			};
		}),
	};
}

export function detectLayoutPreset(
	tiles: CameraLayoutTile[],
	columns: number,
): LayoutPreset | null {
	if (tiles.length === 0) return null;
	const ordered = sortTilesByReadingOrder(tiles);

	if (ordered.length > 1 && ordered.every((t) => t.y === 0 && t.width === 1) && columns === ordered.length) {
		return "strip";
	}

	if (ordered.length >= 2 && columns === 12) {
		const [first, ...rest] = ordered;
		if (first.x === 0 && first.y === 0 && first.width === 8 && rest.every((t) => t.x === 8 && t.width === 4)) {
			return "focus";
		}
	}

	const expectedCols = gridColumnsFor(ordered.length);
	if (columns === expectedCols && ordered.every((t) => t.width === 1)) {
		return "grid";
	}

	return null;
}

const NEW_TILE = { width: 6, height: 4 };

/** Adds cameras at the end, keeping the arrangement in use. An empty layout becomes a grid. */
export function addToLayout(layout: CameraLayout, cameraIds: string[]): CameraLayout {
	const present = new Set(layout.tiles.map((tile) => tile.cameraId));
	const missing = [...new Set(cameraIds)].filter((id) => !present.has(id));
	if (!missing.length) return layout;
	const bottom = layout.tiles.reduce((max, tile) => Math.max(max, tile.y + tile.height), 0);
	const width = Math.min(NEW_TILE.width, layout.columns);
	const perRow = Math.floor(layout.columns / width);
	const tiles = [
		...layout.tiles,
		...missing.map((cameraId, index) => ({
			id: crypto.randomUUID(),
			cameraId,
			x: (index % perRow) * width,
			y: bottom + Math.floor(index / perRow) * NEW_TILE.height,
			width,
			height: NEW_TILE.height,
		})),
	];
	const preset = layout.tiles.length ? detectLayoutPreset(layout.tiles, layout.columns) : "grid";
	return preset ? { ...layout, ...applyLayoutPreset(tiles, preset) } : { ...layout, tiles };
}

export function swapTilePositions(
	tiles: CameraLayoutTile[],
	indexA: number,
	indexB: number,
): CameraLayoutTile[] {
	const ordered = sortTilesByReadingOrder(tiles);
	if (indexA < 0 || indexB < 0 || indexA >= ordered.length || indexB >= ordered.length || indexA === indexB) {
		return tiles;
	}
	const a = ordered[indexA];
	const b = ordered[indexB];
	const posA = { x: a.x, y: a.y, width: a.width, height: a.height };
	const posB = { x: b.x, y: b.y, width: b.width, height: b.height };
	return tiles.map((tile) => {
		if (tile.id === a.id) return { ...tile, ...posB };
		if (tile.id === b.id) return { ...tile, ...posA };
		return tile;
	});
}
