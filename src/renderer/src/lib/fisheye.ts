import { type Orientation, pictureMatrix } from "@shared/orientation";

/** Where the camera is fixed: what "down" means in its picture. */
export type Mount = "ceiling" | "wall" | "table";
/** How the lens spreads the angles from the centre to the edge of the circle. */
export type Projection = "equidistant" | "equisolid" | "stereographic";

export interface Lens {
	mount: Mount;
	projection: Projection;
	/** From one edge of the circle to the other, in degrees. */
	angle: number;
	/** In parts of the width and height of the video, so SD and HD share them even when one is squashed. */
	x: number;
	y: number;
	rx: number;
	ry: number;
}

/** In degrees. A positive pan looks right, a positive tilt looks up, 0 is the horizon (or the axis, on a wall). */
export interface Look {
	pan: number;
	tilt: number;
	/** Height of the view. */
	fov: number;
}

export const ANGLES = { min: 120, max: 220 };
const FOV = { min: 15, max: 110 };
const rad = (degrees: number) => (degrees * Math.PI) / 180;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function defaultLens(width: number, height: number): Lens {
	const radius = Math.min(width, height) / 2;
	return { mount: "ceiling", projection: "equidistant", angle: 180, x: 0.5, y: 0.5, rx: radius / width, ry: radius / height };
}

export function startLook({ mount }: Lens): Look {
	return { pan: 0, tilt: mount === "ceiling" ? -40 : mount === "table" ? 30 : 0, fov: 75 };
}

/** Keeps the middle of the view inside what the lens sees. */
export function settleLook({ pan, tilt, fov }: Look, { mount, angle }: Lens): Look {
	const half = angle / 2;
	const size = clamp(fov, FOV.min, FOV.max);
	if (mount === "wall") {
		const side = Math.min(half, 90);
		return { pan: clamp(pan, -half, half), tilt: clamp(tilt, -side, side), fov: size };
	}
	// All the way around, and from straight down (or up) to the edge of the lens.
	const around = ((((pan + 180) % 360) + 360) % 360) - 180;
	const edge = half - 90;
	return { pan: around, tilt: mount === "ceiling" ? clamp(tilt, -90, edge) : clamp(tilt, -edge, 90), fov: size };
}

type Vector = [number, number, number];
const cross = (a: Vector, b: Vector): Vector => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];

/** Right, down and forward of the view, seen by the camera: x to the right of its picture, y down, z out of the lens. */
export function axes({ pan, tilt }: Look, mount: Mount): [Vector, Vector, Vector] {
	const [p, e] = [rad(pan), rad(tilt)];
	let right: Vector;
	let forward: Vector;
	if (mount === "wall") {
		right = [Math.cos(p), 0, -Math.sin(p)];
		forward = [Math.sin(p) * Math.cos(e), -Math.sin(e), Math.cos(p) * Math.cos(e)];
	} else {
		// On a table the camera looks up, so turning right goes the other way around the picture.
		const side = mount === "ceiling" ? 1 : -1;
		right = [side * Math.cos(p), Math.sin(p), 0];
		forward = [side * Math.sin(p) * Math.cos(e), -Math.cos(p) * Math.cos(e), -side * Math.sin(e)];
	}
	return [right, cross(forward, right), forward];
}

const SPREAD: Record<Projection, (angle: number) => number> = {
	equidistant: (angle) => angle,
	equisolid: (angle) => Math.sin(angle / 2),
	stereographic: (angle) => Math.tan(angle / 2),
};

/** The same calculation as the shader in `fisheyeView.ts`. `u` and `v` go from -1 to 1, right and down. */
export function sourceOf(u: number, v: number, aspect: number, look: Look, lens: Lens, orientation: Orientation) {
	const [right, down, forward] = axes(look, lens.mount);
	const size = Math.tan(rad(look.fov) / 2);
	const ray = forward.map((value, i) => value + right[i] * u * aspect * size + down[i] * v * size);
	const angle = Math.acos(clamp(ray[2] / Math.hypot(...ray), -1, 1));
	const half = rad(lens.angle) / 2;
	if (angle > half) return null;
	const flat = Math.hypot(ray[0], ray[1]) || 1;
	const spread = SPREAD[lens.projection];
	const radius = spread(angle) / spread(half);
	const [dx, dy] = [(ray[0] / flat) * radius, (ray[1] / flat) * radius];
	const [a, b, c, d] = turnOf(orientation);
	const x = lens.x + (a * dx + b * dy) * lens.rx;
	const y = lens.y + (c * dx + d * dy) * lens.ry;
	return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

/** From a direction in the picture, as turned by the user, to the same one in the video. */
export const turnOf = (orientation: Orientation) => pictureMatrix(orientation, 0, 0).slice(0, 4) as [number, number, number, number];

/** Finds the circle over a dark background. Null when there is none to be seen. */
export function findCircle(pixels: Uint8ClampedArray, width: number, height: number): Pick<Lens, "x" | "y" | "rx" | "ry"> | null {
	const light = (x: number, y: number) => {
		const at = (y * width + x) * 4;
		return 0.3 * pixels[at] + 0.59 * pixels[at + 1] + 0.11 * pixels[at + 2];
	};
	const corner = Math.max(2, Math.round(Math.min(width, height) * 0.05));
	const dark: number[] = [];
	for (let y = 0; y < corner; y++)
		for (let x = 0; x < corner; x++)
			dark.push(light(x, y), light(width - 1 - x, y), light(x, height - 1 - y), light(width - 1 - x, height - 1 - y));
	dark.sort((a, b) => a - b);
	// The middle value ignores a date or a logo written in one of the corners.
	const background = dark[dark.length >> 1];
	if (background > 50) return null;

	/** First and last line with a picture, looking only at the middle: that is where a circle is widest. */
	function edges(length: number, across: number, at: (along: number, side: number) => number) {
		const [from, to] = [Math.floor(across * 0.42), Math.ceil(across * 0.58)];
		const lit = (along: number) => {
			let count = 0;
			for (let side = from; side < to; side++) if (at(along, side) > background + 14) count++;
			return count > (to - from) * 0.3;
		};
		let first = 0;
		let last = length - 1;
		while (first < length && !lit(first)) first++;
		while (last > first && !lit(last)) last--;
		return last > first ? { first, last: last + 1, cutFirst: first <= length * 0.01, cutLast: last + 1 >= length * 0.99 } : null;
	}
	const sides = edges(width, height, light);
	const ends = edges(height, width, (y, x) => light(x, y));
	if (!sides || !ends) return null;
	let rx = (sides.last - sides.first) / 2;
	let ry = (ends.last - ends.first) / 2;
	let x = sides.first + rx;
	let y = ends.first + ry;
	const wholeX = !sides.cutFirst && !sides.cutLast;
	const wholeY = !ends.cutFirst && !ends.cutLast;
	// Many cameras cut the top and the bottom of the circle: the side that is whole gives its size.
	if (wholeX && !wholeY && rx > ry) {
		if (ends.cutFirst !== ends.cutLast) y = ends.cutFirst ? ends.last - rx : ends.first + rx;
		ry = rx;
	} else if (wholeY && !wholeX && ry > rx) {
		if (sides.cutFirst !== sides.cutLast) x = sides.cutFirst ? sides.last - ry : sides.first + ry;
		rx = ry;
	}
	const ratio = rx / ry;
	if (Math.min(rx, ry) < Math.min(width, height) * 0.2 || ratio < 0.5 || ratio > 2) return null;
	return { x: x / width, y: y / height, rx: rx / width, ry: ry / height };
}

interface Saved {
	on: boolean;
	lens: Lens | null;
}
type Store = Pick<Storage, "getItem" | "setItem">;
const keyOf = (cameraId: string) => `fisheye:${cameraId}`;
const within = (value: unknown, min: number, max: number) => typeof value === "number" && value >= min && value <= max;

/** Kept in this computer only. What does not make sense is ignored. */
export function readFisheye(cameraId: string, store: Store = localStorage): Saved {
	try {
		const { on, lens } = JSON.parse(store.getItem(keyOf(cameraId)) ?? "{}") as Saved;
		const good =
			!!lens &&
			["ceiling", "wall", "table"].includes(lens.mount) &&
			lens.projection in SPREAD &&
			within(lens.angle, ANGLES.min, ANGLES.max) &&
			within(lens.x, 0, 1) &&
			within(lens.y, 0, 1) &&
			within(lens.rx, 0.05, 2) &&
			within(lens.ry, 0.05, 2);
		return { on: on === true && good, lens: good ? lens : null };
	} catch {
		return { on: false, lens: null };
	}
}

export function saveFisheye(cameraId: string, saved: Saved, store: Store = localStorage) {
	store.setItem(keyOf(cameraId), JSON.stringify(saved));
}
