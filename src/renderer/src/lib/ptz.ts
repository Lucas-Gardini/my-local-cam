import { t } from "@shared/i18n";
import type { PtzMove } from "@shared/camera.types";

export type Direction = "up" | "down" | "left" | "right" | "in" | "out";
export const VECTORS: Record<Direction, PtzMove> = {
	up: { x: 0, y: 1, zoom: 0 },
	down: { x: 0, y: -1, zoom: 0 },
	left: { x: -1, y: 0, zoom: 0 },
	right: { x: 1, y: 0, zoom: 0 },
	in: { x: 0, y: 0, zoom: 1 },
	out: { x: 0, y: 0, zoom: -1 },
};
export const SPEEDS = [
	{ label: t("Lenta"), value: 0.25 },
	{ label: t("Média"), value: 0.5 },
	{ label: t("Rápida"), value: 1 },
];

/** Well under the 1.5 s after which the main process stops the camera. */
const RENEW_EVERY = 500;

const same = (a: PtzMove | null, b: PtzMove | null) => a?.x === b?.x && a?.y === b?.y && a?.zoom === b?.zoom;

/** Repeats the movement while it is held. If this page hangs, the renewals end and the camera stops. */
export function bindPtz(target: EventTarget, send: (move: PtzMove | null) => Promise<void>, failed: () => void) {
	let wanted: PtzMove | null = null;
	let pending = 0;
	let timer: ReturnType<typeof setInterval> | undefined;

	function push(move: PtzMove | null) {
		pending++;
		send(move)
			.catch(() => {
				if (move && same(move, wanted)) end();
				failed();
			})
			.finally(() => pending--);
	}
	function end() {
		clearInterval(timer);
		wanted = null;
	}
	function stop() {
		if (!wanted) return;
		end();
		push(null);
	}
	target.addEventListener("blur", stop);
	return {
		stop,
		move(next: PtzMove) {
			if (same(next, wanted)) return;
			clearInterval(timer);
			wanted = next;
			push(next);
			timer = setInterval(() => {
				if (wanted && !pending) push(wanted);
			}, RENEW_EVERY);
		},
		dispose() {
			target.removeEventListener("blur", stop);
			stop();
		},
	};
}

/** + and - already belong to the digital zoom. */
const KEYS: Record<string, PtzMove> = {
	ArrowUp: VECTORS.up,
	ArrowDown: VECTORS.down,
	ArrowLeft: VECTORS.left,
	ArrowRight: VECTORS.right,
	PageUp: VECTORS.in,
	PageDown: VECTORS.out,
};
export const isPtzKey = (key: string) => Object.hasOwn(KEYS, key);

const orNull = (move: PtzMove) => (move.x || move.y || move.zoom ? move : null);

export function keysMove(pressed: ReadonlySet<string>): PtzMove | null {
	const total = { x: 0, y: 0, zoom: 0 };
	for (const key of pressed) {
		if (!isPtzKey(key)) continue;
		total.x += KEYS[key].x;
		total.y += KEYS[key].y;
		total.zoom += KEYS[key].zoom;
	}
	return orNull(total);
}

/** Worn sticks do not rest exactly at the centre. */
const DEAD_ZONE = 0.2;
/** In tenths, or a hand that shakes would send a command each time. */
const level = (value = 0) =>
	Math.abs(value) <= DEAD_ZONE ? 0 : (Math.sign(value) * Math.round(((Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE)) * 10)) / 10;

/** Left stick turns the camera; the triggers move the zoom. */
export function stickMove({ axes, buttons }: { axes: readonly number[]; buttons: readonly { value: number }[] }) {
	const zoom = level((buttons[7]?.value ?? 0) - (buttons[6]?.value ?? 0));
	return orNull({ x: level(axes[0]) + 0, y: 0 - level(axes[1]), zoom: zoom + 0 });
}
