import type { PtzMove } from "@shared/camera.types";

/** How long a movement lasts without being renewed. */
export const MOVE_LIMIT = 1500;

interface Device {
	/** Called again for each renewal. */
	move(move: PtzMove): Promise<void>;
	stop(): Promise<void>;
}

/**
 * Keeps a camera from turning forever: whoever moves it must renew the movement, so a page that
 * hangs, falls or loses the button's release stops the camera by itself.
 */
export function createMotion(device: Device, limit = MOVE_LIMIT) {
	let wanted: PtzMove | null = null;
	let running = false;
	let timer: NodeJS.Timeout | undefined;
	/** A stop on its way, with no movement sent after it: another one would say the same. */
	let stopping: Promise<void> | null = null;

	function halt() {
		if (stopping) return stopping;
		const mine: Promise<void> = device.stop().finally(() => {
			if (stopping === mine) stopping = null;
		});
		stopping = mine;
		return mine;
	}
	function go(move: PtzMove) {
		stopping = null;
		return device.move(move);
	}
	async function stop() {
		clearTimeout(timer);
		if (!wanted) return;
		wanted = null;
		await halt();
	}
	return {
		moving: () => wanted !== null,
		stop,
		async move(next: PtzMove) {
			wanted = next;
			clearTimeout(timer);
			timer = setTimeout(() => void stop().catch(() => {}), limit);
			if (running) return;
			running = true;
			try {
				// Only the latest request matters to a slow camera. A stop may also have arrived before a
				// delayed movement was accepted, and then it is sent again.
				for (let sent: PtzMove | null = null; wanted !== sent; ) {
					sent = wanted;
					await (sent ? go(sent) : halt());
				}
			} catch (error) {
				clearTimeout(timer);
				wanted = null;
				await halt().catch(() => {});
				throw error;
			} finally {
				running = false;
			}
		},
	};
}
export type Motion = ReturnType<typeof createMotion>;
