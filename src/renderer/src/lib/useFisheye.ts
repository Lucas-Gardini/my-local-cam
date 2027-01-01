import type { Orientation } from "@shared/orientation";
import { type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { defaultLens, findCircle, type Lens, type Look, readFisheye, saveFisheye, settleLook, startLook } from "./fisheye";
import { createFisheyeView } from "./fisheyeView";

const KEYS: Record<string, number> = { "+": 0.8, "=": 0.8, "-": 1.25, _: 1.25 };
const TURN: Record<string, [number, number]> = {
	ArrowLeft: [-0.1, 0],
	ArrowRight: [0.1, 0],
	ArrowUp: [0, 0.1],
	ArrowDown: [0, -0.1],
};
const ANYWHERE: Look = { pan: 0, tilt: 0, fov: 75 };

/** The circle of the lens in this frame. Without one to be seen, the largest that fits. */
export function lensFrom(video: HTMLVideoElement, previous?: Lens | null): Lens {
	const { videoWidth, videoHeight } = video;
	const scale = Math.min(1, 480 / Math.max(videoWidth, videoHeight));
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(videoWidth * scale);
	canvas.height = Math.round(videoHeight * scale);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	context?.drawImage(video, 0, 0, canvas.width, canvas.height);
	const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
	const found = pixels && findCircle(pixels, canvas.width, canvas.height);
	return { ...defaultLens(videoWidth, videoHeight), ...previous, ...found };
}

/** A flat view of a fisheye camera, moved like a PTZ. The camera and the stream are left alone. */
export function useFisheye(
	area: RefObject<HTMLElement>,
	video: HTMLVideoElement | null,
	cameraId: string,
	available: boolean,
	orientation: Orientation,
	onFailure: () => void,
) {
	const [saved, setSaved] = useState(() => readFisheye(cameraId));
	const { lens } = saved;
	const [look, setLook] = useState<Look>(() => (lens ? startLook(lens) : ANYWHERE));
	const [dragging, setDragging] = useState(false);
	const canvas = useRef<HTMLCanvasElement>(null);
	const view = useRef<ReturnType<typeof createFisheyeView>>();
	const press = useRef<{ id: number; x: number; y: number; moved: boolean }>();
	const on = available && saved.on;
	const shown = on && !!video;

	const scene = useRef({ look, lens, orientation });
	scene.current = { look, lens, orientation };
	const failure = useRef(onFailure);
	failure.current = onFailure;
	const draw = useRef((frame: TexImageSource | null) => {
		const { look, lens, orientation } = scene.current;
		if (lens) view.current?.draw(frame, look, lens, orientation);
	}).current;

	function change(next: typeof saved) {
		setSaved(next);
		saveFisheye(cameraId, next);
	}
	function setLens(next: Lens) {
		change({ on: true, lens: next });
		setLook((old) => (next.mount === lens?.mount ? settleLook(old, next) : startLook(next)));
	}
	const move = (next: (old: Look) => Look) => setLook((old) => (lens ? settleLook(next(old), lens) : old));

	useLayoutEffect(() => {
		const element = canvas.current;
		if (!shown || !video || !element) return;
		const fail = () => {
			setSaved((old) => ({ ...old, on: false }));
			failure.current();
		};
		try {
			view.current = createFisheyeView(element);
		} catch {
			return fail();
		}
		let request = 0;
		const frame = () => {
			draw(video);
			request = video.requestVideoFrameCallback(frame);
		};
		if (video.readyState >= 2) frame();
		else request = video.requestVideoFrameCallback(frame);
		const resize = new ResizeObserver(() => draw(null));
		resize.observe(element);
		element.addEventListener("webglcontextlost", fail);
		return () => {
			element.removeEventListener("webglcontextlost", fail);
			video.cancelVideoFrameCallback(request);
			resize.disconnect();
			view.current?.dispose();
			view.current = undefined;
		};
	}, [shown, video, draw]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each of them changes the picture
	useLayoutEffect(() => draw(null), [draw, look, lens, orientation]);

	useEffect(() => {
		const element = area.current;
		if (!element || !shown || !lens) return;
		function wheel(event: WheelEvent) {
			if (!event.deltaY || (event.target as HTMLElement).closest("[data-fisheye-panel]")) return;
			event.preventDefault();
			const delta = Math.max(-200, Math.min(200, event.deltaY));
			setLook((old) => settleLook({ ...old, fov: old.fov * Math.exp(delta * 0.002) }, lens as Lens));
		}
		element.addEventListener("wheel", wheel, { passive: false });
		return () => element.removeEventListener("wheel", wheel);
	}, [area, shown, lens]);

	function release() {
		if (press.current) press.current.id = -1;
		setDragging(false);
	}
	return {
		on,
		/** Something is being drawn. */
		shown,
		canvas,
		lens,
		look,
		setLens,
		dragging,
		toggle() {
			if (saved.on) return change({ ...saved, on: false });
			if (!video) return;
			const next = lens ?? lensFrom(video);
			change({ on: true, lens: next });
			setLook(startLook(next));
		},
		/** As on screen. Drawn again because WebGL does not keep the last picture. */
		picture() {
			draw(video);
			return new Promise<Blob | null>((resolve) => (canvas.current ? canvas.current.toBlob(resolve, "image/png") : resolve(null)));
		},
		key(name: string, shift: boolean) {
			if (!shown || !lens) return false;
			if (shift && name in TURN) {
				const [x, y] = TURN[name];
				move((old) => ({ ...old, pan: old.pan + x * old.fov, tilt: old.tilt + y * old.fov }));
			} else if (name in KEYS) move((old) => ({ ...old, fov: old.fov * KEYS[name] }));
			else if (name === "0") setLook(startLook(lens));
			else return false;
			return true;
		},
		dragged: () => press.current?.moved ?? false,
		drag: {
			onPointerDown(event: PointerEvent<HTMLElement>) {
				if (event.button !== 0 || !event.isPrimary) return;
				press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
				event.currentTarget.setPointerCapture(event.pointerId);
				setDragging(true);
			},
			onPointerMove(event: PointerEvent<HTMLElement>) {
				const start = press.current;
				if (!start || start.id !== event.pointerId) return;
				const dx = event.clientX - start.x;
				const dy = event.clientY - start.y;
				if (!start.moved && Math.hypot(dx, dy) < 4) return;
				Object.assign(start, { x: event.clientX, y: event.clientY, moved: true });
				const height = area.current?.clientHeight || 1;
				// The scene follows the pointer.
				move((old) => ({ ...old, pan: old.pan - (dx / height) * old.fov, tilt: old.tilt + (dy / height) * old.fov }));
			},
			onPointerUp: release,
			onPointerCancel: release,
			onLostPointerCapture: release,
		},
	};
}
