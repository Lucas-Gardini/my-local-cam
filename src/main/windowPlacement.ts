export interface Bounds {
	x: number;
	y: number;
	width: number;
	height: number;
}
export interface Screen {
	bounds: Bounds;
	workArea: Bounds;
}

const shared = (a: Bounds, b: Bounds) => ({
	width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)),
	height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)),
});
const overlap = (a: Bounds, b: Bounds) => {
	const { width, height } = shared(a, b);
	return width * height;
};

/** The connected monitor showing most of the window, if any shows it at all. */
export function homeScreen<T extends Screen>(saved: Bounds, screens: T[]): T | undefined {
	const [best] = [...screens].sort((a, b) => overlap(saved, b.bounds) - overlap(saved, a.bounds));
	return best && overlap(saved, best.bounds) > 0 ? best : undefined;
}

/** Moves the window, and shrinks it if needed, to stay inside the area. */
export function fitInside(window: Bounds, area: Bounds): Bounds {
	const width = Math.min(window.width, area.width);
	const height = Math.min(window.height, area.height);
	return {
		x: Math.max(area.x, Math.min(window.x, area.x + area.width - width)),
		y: Math.max(area.y, Math.min(window.y, area.y + area.height - height)),
		width,
		height,
	};
}

const TITLE_HEIGHT = 40;
const REACHABLE = { width: 120, height: 16 };

/** Saved place of the main window, changed only when its title bar cannot be reached. */
export function placeMain(saved: Bounds, screens: Screen[], primary: Screen): Bounds {
	const { x, y, width, height } = saved;
	const title = { x, y, width, height: TITLE_HEIGHT };
	const reachable = screens.some(({ workArea }) => {
		const visible = shared(title, workArea);
		return visible.width >= REACHABLE.width && visible.height >= REACHABLE.height;
	});
	if (reachable) return { x, y, width, height };
	const home = homeScreen(saved, screens);
	if (home) return fitInside(saved, home.workArea);
	const area = primary.workArea;
	return fitInside(
		{
			x: area.x + Math.round((area.width - width) / 2),
			y: area.y + Math.round((area.height - height) / 2),
			width,
			height,
		},
		area,
	);
}
