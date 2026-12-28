import { app } from "electron";
import { openGpuCounter } from "./gpuCounter";
import { createLoadDetector, type EngineUse, heaviestProgram } from "./gpuLoad";
import { logError } from "./log";

const INTERVAL = 5000;

let readable = process.platform === "win32";
let busy = false;
let timer: ReturnType<typeof setInterval> | undefined;

/** Watches how much other programs use the GPU, only while the automatic mode is chosen. */
export const gpuMonitor = {
	readable: () => readable,
	busy: () => busy,
	start(wanted: () => boolean, changed: () => void): void {
		if (!readable || timer) return;
		let read: (() => EngineUse[] | null) | undefined;
		let detect = createLoadDetector();
		let opening = false;

		async function tick() {
			if (!wanted()) {
				detect = createLoadDetector();
				busy = false;
				return;
			}
			if (opening) return;
			try {
				if (!read) {
					opening = true;
					read = await openGpuCounter();
					opening = false;
				}
				const items = read();
				const own = new Set(app.getAppMetrics().map(({ pid }) => pid));
				const next = detect(items && heaviestProgram(items, own), performance.now());
				if (next === busy) return;
				busy = next;
			} catch {
				logError("gpu", "não foi possível ler o uso da placa de vídeo");
				gpuMonitor.stop();
				readable = false;
				busy = false;
			}
			changed();
		}
		timer = setInterval(() => void tick(), INTERVAL);
		timer.unref();
	},
	stop(): void {
		clearInterval(timer);
		timer = undefined;
	},
};
