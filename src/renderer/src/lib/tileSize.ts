import type { CameraLayout } from "@shared/layout.types";

export const GRID_MARGIN = 6;

/** Real pixels across. SD streams are usually 640 wide, so below this HD shows nothing more. */
const TO_SD = 480;
/** Larger than `TO_SD`, so a size near the limit does not keep switching. */
const BACK_TO_HD = 560;

export interface GridArea {
	width: number;
	height: number;
	/** `devicePixelRatio`. */
	scale: number;
}

export function rowHeightFor(height: number, rows: number, min = 24): number {
	return Math.max(min, Math.floor((height - GRID_MARGIN * rows) / rows));
}
export const rowsOf = ({ tiles }: CameraLayout) => tiles.reduce((max, tile) => Math.max(max, tile.y + tile.height), 0);

/** The tiles too small for HD to make a difference. `before` is the previous answer. */
export function smallTiles(layout: CameraLayout, area: GridArea, before: ReadonlySet<string>): Set<string> {
	const column = (area.width - GRID_MARGIN * (layout.columns - 1)) / layout.columns;
	const row = rowHeightFor(area.height, Math.max(rowsOf(layout), 1));
	const small = layout.tiles.filter(({ id, width, height }) => {
		const across = column * width + GRID_MARGIN * (width - 1);
		const down = row * height + GRID_MARGIN * (height - 1);
		// The picture fills the tile, so a tall one also needs a wide picture.
		const pixels = Math.max(across, (down * 16) / 9) * area.scale;
		return pixels < (before.has(id) ? BACK_TO_HD : TO_SD);
	});
	return new Set(small.map((tile) => tile.id));
}
