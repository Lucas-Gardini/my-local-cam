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

	async function stop() {
		clearTimeout(timer);
		if (!wanted) return;
		wanted = null;
		await device.stop();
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
					await (sent ? device.move(sent) : device.stop());
				}
			} catch (error) {
				clearTimeout(timer);
				wanted = null;
				await device.stop().catch(() => {});
				throw error;
			} finally {
				running = false;
			}
		},
	};
}
export type Motion = ReturnType<typeof createMotion>;
