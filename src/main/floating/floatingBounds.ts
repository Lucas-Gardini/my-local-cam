import type { FloatingBounds } from "@shared/floating.types";
import { fitInside, homeScreen, type Screen } from "../windowPlacement";

const MARGIN = 24;
const SIZE = { width: 384, height: 216 };

/** Saved place, moved only as needed to stay inside a connected monitor. */
export function placeFloating(
	saved: FloatingBounds | undefined,
	screens: Screen[],
	primary: Screen,
): FloatingBounds {
	const home = saved && homeScreen(saved, screens);
	if (home) return fitInside(saved, home.bounds);
	const { width, height } = fitInside({ x: 0, y: 0, ...SIZE, ...saved }, primary.bounds);
	const corner = primary.workArea;
	return fitInside(
		{ x: corner.x + corner.width - width - MARGIN, y: corner.y + MARGIN, width, height },
		primary.bounds,
	);
}
