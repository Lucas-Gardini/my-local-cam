import type { FloatingBounds } from "@shared/floating.types";

interface Screen {
	bounds: FloatingBounds;
	workArea: FloatingBounds;
}
const MARGIN = 24;
const SIZE = { width: 384, height: 216 };

const overlap = (a: FloatingBounds, b: FloatingBounds) =>
	Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
	Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Saved place, moved only as needed to stay inside a connected monitor. */
export function placeFloating(
	saved: FloatingBounds | undefined,
	screens: Screen[],
	primary: Screen,
): FloatingBounds {
	const size = saved ?? SIZE;
	const home = saved && screens.find((s) => overlap(saved, s.bounds) > 0);
	const target = home
		? screens.reduce((best, s) => (overlap(saved, s.bounds) > overlap(saved, best.bounds) ? s : best), home)
		: primary;
	const area = target.bounds;
	const width = Math.min(size.width, area.width);
	const height = Math.min(size.height, area.height);
	const corner = target.workArea;
	const x = home ? saved.x : corner.x + corner.width - width - MARGIN;
	const y = home ? saved.y : corner.y + MARGIN;
	return {
		x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
		y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
		width,
		height,
	};
}
