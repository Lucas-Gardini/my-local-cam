import type { PtzMove } from "@shared/camera.types";
import { type DvrConnection, DvrError } from "../recordings/dvr";

const IDLE = 60_000;
/** A side this much weaker than the other is only a shaky stick. */
const DIAGONAL = 0.4;

export function ptzCommand({ x, y, zoom }: PtzMove) {
	const strength = Math.max(Math.abs(x), Math.abs(y));
	const step = (value: number) => Math.min(8, Math.max(1, Math.ceil(Math.abs(value) * 8)));
	if (zoom) return { command: zoom > 0 ? "ZoomTile" : "ZoomWide", step: step(zoom) };
	const side = (value: number, positive: string, negative: string) =>
		Math.abs(value) < strength * DIAGONAL || !value ? "" : value > 0 ? positive : negative;
	return { command: `Direction${side(x, "Right", "Left")}${side(y, "Up", "Down")}`, step: step(strength) };
}
type Command = ReturnType<typeof ptzCommand>;

/**
 * Movement of an XMEye camera. It has no time limit of its own: it turns until told to stop, so a
 * stop that did not arrive is sent again through a new connection.
 */
export function createXmPtz(open: () => Promise<DvrConnection>, channel: number) {
	let connection: Promise<DvrConnection> | null = null;
	let active: Command | null = null;
	let queue: Promise<unknown> = Promise.resolve();
	let idle: NodeJS.Timeout | undefined;

	/** One at a time: the DVR answers in order. */
	function enqueue<T>(run: () => Promise<T>): Promise<T> {
		const result = queue.then(run, run);
		queue = result.catch(() => {});
		return result;
	}
	async function disconnect() {
		clearTimeout(idle);
		const closing = connection;
		connection = null;
		(await closing?.catch(() => null))?.close();
	}
	async function send({ command, step }: Command, start: boolean): Promise<void> {
		clearTimeout(idle);
		for (let attempt = 0; ; attempt++) {
			try {
				connection ??= open();
				await (await connection).ptz(channel, command, step, start);
				break;
			} catch (error) {
				await disconnect();
				const reason = error instanceof DvrError ? error.reason : "unknown";
				// The DVR may have closed an idle connection. A refused password is never tried again.
				if (attempt || (start ? reason !== "unavailable" : reason === "authentication")) throw error;
			}
		}
		idle = setTimeout(() => void enqueue(disconnect), IDLE);
		idle.unref();
	}
	async function halt() {
		const moving = active;
		active = null;
		if (moving) await send(moving, false);
	}

	return {
		/** Whether the DVR lets this user in. It does not say if the camera turns. */
		check: () =>
			enqueue(async () => {
				connection ??= open();
				try {
					await connection;
				} catch (error) {
					connection = null;
					throw error;
				}
			}),
		move: (move: PtzMove) =>
			enqueue(async () => {
				const next = ptzCommand(move);
				if (active?.command === next.command && active.step === next.step) return;
				if (active && active.command !== next.command) await halt();
				active = next;
				try {
					await send(next, true);
				} catch (error) {
					if (error instanceof DvrError && error.reason === "authentication") active = null;
					throw error;
				}
			}),
		stop: () => enqueue(halt),
		close: () => enqueue(disconnect),
	};
}
