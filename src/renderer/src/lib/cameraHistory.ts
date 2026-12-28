import type { CameraReport } from "@shared/history";
import type { PlayerState } from "./player";

/** Opening and closing several videos at once becomes a single message. */
const DELAY = 1000;

/** What the states of the videos say. While it still connects for the first time, there is nothing to tell. */
export function summarize(
	views: Iterable<{ cameraId: string; state: PlayerState }>,
	now: number,
): CameraReport[] {
	const cameras = new Map<string, CameraReport>();
	for (const { cameraId, state } of views) {
		const on = state.status === "online";
		if (!on && (state.status === "connecting" || state.status === "idle")) continue;
		const downFor = on ? 0 : Math.max(0, now - (state.downSince ?? now));
		const other = cameras.get(cameraId);
		// The same camera can be on the grid and expanded.
		if (other?.on || (other && !on && other.downFor >= downFor)) continue;
		cameras.set(cameraId, { cameraId, on, downFor, reason: on ? null : state.reason });
	}
	return [...cameras.values()];
}

const views = new Map<symbol, { cameraId: string; state: PlayerState }>();
let timer: number | undefined;
function send() {
	timer ??= window.setTimeout(() => {
		timer = undefined;
		// Refused while locked, when there is no video anyway.
		void window.myLocalCam.history.report(summarize(views.values(), performance.now())).catch(() => {});
	}, DELAY);
}

/** One for each video of a registered camera. Returns how to end it. */
export function followCamera(view: symbol, cameraId: string, state: PlayerState | null): void {
	if (state) views.set(view, { cameraId, state });
	else if (!views.delete(view)) return;
	send();
}
