import type { PtzAction } from "./camera.types";

/** How the picture is shown: turned clockwise and then mirrored, as seen on screen. */
export interface Orientation {
	rotation: 0 | 90 | 180 | 270;
	mirrored: boolean;
}

export const UPRIGHT: Orientation = { rotation: 0, mirrored: false };

/** On its side, width and height trade places. */
export const isTurned = ({ rotation }: Orientation) => rotation === 90 || rotation === 270;

export const pictureSize = (orientation: Orientation, width: number, height: number) =>
	isTurned(orientation) ? { width: height, height: width } : { width, height };

export function videoTransform({ rotation, mirrored }: Orientation): string {
	return [mirrored && "scaleX(-1)", rotation && `rotate(${rotation}deg)`].filter(Boolean).join(" ");
}

type Matrix = [number, number, number, number, number, number];

/** From the pixels of the video to the pixels of the picture, in the order canvas expects. */
export function pictureMatrix(orientation: Orientation, videoWidth: number, videoHeight: number): Matrix {
	const { width, height } = pictureSize(orientation, videoWidth, videoHeight);
	const turns: Record<Orientation["rotation"], Matrix> = {
		0: [1, 0, 0, 1, 0, 0],
		90: [0, 1, -1, 0, width, 0],
		180: [-1, 0, 0, -1, width, height],
		270: [0, -1, 1, 0, 0, height],
	};
	const [a, b, c, d, e, f] = turns[orientation.rotation];
	return orientation.mirrored ? [-a, b, -c, d, width - e, f] : [a, b, c, d, e, f];
}

const CLOCKWISE = ["up", "right", "down", "left"] as const;

/** The camera knows nothing about the turn: translates the direction seen on screen to its own. */
export function cameraDirection(action: PtzAction, { rotation, mirrored }: Orientation): PtzAction {
	const index = CLOCKWISE.indexOf(action as (typeof CLOCKWISE)[number]);
	if (index < 0) return action;
	const seen = mirrored && index % 2 ? (index + 2) % 4 : index;
	return CLOCKWISE[(seen + 4 - rotation / 90) % 4];
}
