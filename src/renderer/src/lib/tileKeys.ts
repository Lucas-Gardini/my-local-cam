import type { CameraLayoutTile } from "@shared/layout.types";
import type { Layout } from "react-grid-layout";
import { compact, moveElement } from "react-grid-layout/build/utils";

const DIRECTIONS: Record<string, { x: number; y: number }> = {
	ArrowLeft: { x: -1, y: 0 },
	ArrowRight: { x: 1, y: 0 },
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 },
};

/** What dragging or resizing with the mouse would do, by the same rules of the grid. Null if nothing changes. */
export function changeTile(
	tiles: CameraLayoutTile[],
	columns: number,
	id: string,
	key: string,
	resize: boolean,
): CameraLayoutTile[] | null {
	const direction = DIRECTIONS[key];
	const tile = tiles.find((entry) => entry.id === id);
	if (!direction || !tile) return null;
	const items = (): Layout[] => tiles.map(({ id: i, x, y, width: w, height: h }) => ({ i, x, y, w, h }));
	const back = (layout: Layout[]) => {
		const places = new Map(layout.map((item) => [item.i, item]));
		return tiles.map((entry) => {
			const { x, y, w, h } = places.get(entry.id) as Layout;
			return { ...entry, x, y, width: w, height: h };
		});
	};

	if (resize) {
		const width = Math.min(columns - tile.x, Math.max(1, tile.width + direction.x));
		const height = Math.max(1, tile.height + direction.y);
		if (width === tile.width && height === tile.height) return null;
		const layout = items().map((item) => (item.i === id ? { ...item, w: width, h: height } : item));
		return back(compact(layout, "vertical", columns));
	}

	const bottom = Math.max(...tiles.map((entry) => entry.y + entry.height));
	// The grid pulls everything up, so a short step down ends where it began. Goes on until it counts.
	for (let step = 1; step <= Math.max(columns, bottom); step++) {
		const x = tile.x + direction.x * step;
		const y = tile.y + direction.y * step;
		if (x < 0 || y < 0 || x + tile.width > columns) return null;
		const layout = items();
		const item = layout.find((entry) => entry.i === id) as Layout;
		const moved = back(compact(moveElement(layout, item, x, y, true, false, "vertical", columns), "vertical", columns));
		const now = moved.find((entry) => entry.id === id) as CameraLayoutTile;
		if ((now.x - tile.x) * direction.x > 0 || (now.y - tile.y) * direction.y > 0) return moved;
	}
	return null;
}
