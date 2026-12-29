import { locale } from "@shared/i18n";
import type { CameraFitMode } from "@shared/camera.types";

/** Offsets are fractions of the visible area, so the view survives a resize. */
export type View = { scale: number; x: number; y: number };
export type Frame = {
	width: number;
	height: number;
	videoWidth: number;
	videoHeight: number;
	fit: CameraFitMode;
};

export const NO_ZOOM: View = { scale: 1, x: 0, y: 0 };
const MAX_ZOOM = 8;

/** Size of the whole video as drawn in the area at 1x. Preencher makes it larger than the area. */
function drawn({ width, height, videoWidth, videoHeight, fit }: Frame) {
	if (!videoWidth || !videoHeight) return { ratio: 1, width, height };
	const ratios = [width / videoWidth, height / videoHeight];
	const ratio = fit === "contain" ? Math.min(...ratios) : Math.max(...ratios);
	return { ratio, width: videoWidth * ratio, height: videoHeight * ratio };
}

/** Keeps the image covering the area, or centred while it is smaller than the area. */
function clamp(offset: number, scale: number, area: number, image: number) {
	const shown = Math.min(image, area) / area;
	if (scale * shown <= 1) return (1 - scale) / 2;
	const margin = (1 - shown) / 2;
	return Math.min(0 - scale * margin, Math.max(1 - scale * (margin + shown), offset));
}

export function settle(view: View, frame: Frame): View {
	if (view.scale === 1 || !frame.width || !frame.height) return view;
	const image = drawn(frame);
	const x = clamp(view.x, view.scale, frame.width, image.width);
	const y = clamp(view.y, view.scale, frame.height, image.height);
	return x === view.x && y === view.y ? view : { scale: view.scale, x, y };
}

export function zoomAt(
	view: View,
	factor: number,
	at: { x: number; y: number },
	frame: Frame,
): View {
	const scale = Math.min(MAX_ZOOM, view.scale * factor);
	if (scale < 1.01 || !frame.width || !frame.height) return NO_ZOOM;
	const px = at.x / frame.width;
	const py = at.y / frame.height;
	const growth = scale / view.scale;
	return settle(
		{ scale, x: px - (px - view.x) * growth, y: py - (py - view.y) * growth },
		frame,
	);
}

export function pan(view: View, dx: number, dy: number, frame: Frame): View {
	if (view.scale === 1 || !frame.width || !frame.height) return view;
	return settle(
		{ ...view, x: view.x + dx / frame.width, y: view.y + dy / frame.height },
		frame,
	);
}

/** Part of the frame, in video pixels, to save: all of it at 1x, only what is on screen when zoomed. */
export function visibleRect(view: View, frame: Frame) {
	if (view.scale === 1 || !frame.width || !frame.height)
		return { x: 0, y: 0, width: frame.videoWidth, height: frame.videoHeight };
	const { ratio, width, height } = drawn(frame);
	const axis = (offset: number, area: number, image: number, size: number) => {
		const start = (-offset * area) / view.scale - (area - image) / 2;
		const from = Math.max(0, Math.round(start / ratio));
		const to = Math.min(size, Math.round((start + area / view.scale) / ratio));
		return [from, Math.max(1, to - from)];
	};
	const [x, w] = axis(view.x, frame.width, width, frame.videoWidth);
	const [y, h] = axis(view.y, frame.height, height, frame.videoHeight);
	return { x, y, width: w, height: h };
}

export function formatZoom(scale: number) {
	return `${scale.toLocaleString(locale(), { maximumFractionDigits: 1 })}×`;
}
