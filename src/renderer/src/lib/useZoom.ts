import type { CameraFitMode } from "@shared/camera.types";
import { type Orientation, pictureSize } from "@shared/orientation";
import { type PointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { NO_ZOOM, pan, settle, type View, zoomAt } from "./zoom";

const KEYS: Record<string, number> = { "+": 1.25, "=": 1.25, "-": 0.8, _: 0.8, "0": 0 };

/** Where the view goes, in parts of the area. */
const PAN: Record<string, [number, number]> = {
	ArrowLeft: [-0.1, 0],
	ArrowRight: [0.1, 0],
	ArrowUp: [0, -0.1],
	ArrowDown: [0, 0.1],
};

/** Nearest ancestor the wheel would scroll, if any. */
function scrolls(element: HTMLElement | null): boolean {
	for (let node = element; node; node = node.parentElement)
		if (
			node.scrollHeight > node.clientHeight + 1 &&
			/auto|scroll/.test(getComputedStyle(node).overflowY)
		)
			return true;
	return false;
}

/** Digital zoom: only transforms the picture, the stream is left alone. */
export function useZoom(
	area: RefObject<HTMLElement>,
	video: HTMLVideoElement | null,
	fit: CameraFitMode,
	enabled: boolean,
	resetKey: string,
	{ rotation, mirrored }: Orientation,
) {
	const [view, setView] = useState(NO_ZOOM);
	const [dragging, setDragging] = useState(false);
	const drag = useRef<{ id: number; x: number; y: number; moved: boolean }>();
	const current = useRef<View>(view);
	current.current = view;

	const frame = useCallback(() => {
		// clientWidth leaves the border out, like the picture itself.
		const { clientWidth = 0, clientHeight = 0 } = area.current ?? {};
		const picture = pictureSize({ rotation, mirrored }, video?.videoWidth ?? 0, video?.videoHeight ?? 0);
		return {
			width: clientWidth,
			height: clientHeight,
			videoWidth: picture.width,
			videoHeight: picture.height,
			fit,
		};
	}, [area, video, fit, rotation, mirrored]);
	const reset = useCallback(() => setView(NO_ZOOM), []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: the key exists to trigger the reset
	useEffect(reset, [reset, resetKey, enabled, rotation, mirrored]);

	useEffect(() => {
		const element = area.current;
		if (!element || !enabled) return;
		function wheel(event: WheelEvent) {
			// Where the grid scrolls, the wheel keeps scrolling unless Ctrl is held.
			if (!event.deltaY || (!event.ctrlKey && current.current.scale === 1 && scrolls(element)))
				return;
			event.preventDefault();
			const box = element!.getBoundingClientRect();
			const at = {
				x: event.clientX - box.left - element!.clientLeft,
				y: event.clientY - box.top - element!.clientTop,
			};
			const delta = Math.max(-200, Math.min(200, event.deltaY));
			setView((old) => zoomAt(old, Math.exp(-delta * 0.002), at, frame()));
		}
		const resize = new ResizeObserver(() => setView((old) => settle(old, frame())));
		resize.observe(element);
		element.addEventListener("wheel", wheel, { passive: false });
		return () => {
			resize.disconnect();
			element.removeEventListener("wheel", wheel);
		};
	}, [area, enabled, frame]);

	function key(name: string, shift: boolean) {
		if (enabled && shift && view.scale > 1 && name in PAN) {
			const { width, height } = frame();
			const [x, y] = PAN[name];
			setView((old) => pan(old, -x * width, -y * height, frame()));
			return true;
		}
		if (!enabled || !(name in KEYS)) return false;
		const { width, height } = frame();
		setView((old) => zoomAt(old, KEYS[name], { x: width / 2, y: height / 2 }, frame()));
		return true;
	}
	function release() {
		if (drag.current) drag.current.id = -1;
		setDragging(false);
	}

	return {
		view,
		zoomed: view.scale > 1,
		dragging,
		frame,
		reset,
		key,
		/** True when the last press moved the picture, so it is not taken for a click. */
		dragged: () => drag.current?.moved ?? false,
		drag: {
			onPointerDown(event: PointerEvent<HTMLElement>) {
				if (event.button !== 0 || !event.isPrimary) return;
				drag.current = { id: -1, x: event.clientX, y: event.clientY, moved: false };
				if (view.scale === 1) return;
				drag.current.id = event.pointerId;
				event.currentTarget.setPointerCapture(event.pointerId);
				setDragging(true);
			},
			onPointerMove(event: PointerEvent<HTMLElement>) {
				const start = drag.current;
				if (!start || start.id !== event.pointerId) return;
				const dx = event.clientX - start.x;
				const dy = event.clientY - start.y;
				if (!start.moved && Math.hypot(dx, dy) < 4) return;
				Object.assign(start, { x: event.clientX, y: event.clientY, moved: true });
				setView((old) => pan(old, dx, dy, frame()));
			},
			onPointerUp: release,
			onPointerCancel: release,
			onLostPointerCapture: release,
		},
	};
}
