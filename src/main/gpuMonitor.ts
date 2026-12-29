import { app } from "electron";
import { openGpuCounter } from "./gpuCounter";
import { createLoadDetector, type EngineUse, heaviestProgram } from "./gpuLoad";
import { linuxGpuReadable, openLinuxGpu } from "./linuxGpu";
import { logError } from "./log";

const INTERVAL = 5000;

let readable = process.platform === "win32";
let busy = false;
let timer: ReturnType<typeof setInterval> | undefined;

const ownPrograms = () => new Set(app.getAppMetrics().map(({ pid }) => pid));

/** Watches how much other programs use the GPU, only while the automatic mode is chosen. */
export const gpuMonitor = {
	readable: () => readable,
	busy: () => busy,
	/** On Linux it depends on the card. Without this, the option stays hidden. */
	async prepare(): Promise<void> {
		if (process.platform === "linux") readable = await linuxGpuReadable();
	},
	start(wanted: () => boolean, changed: () => void): void {
		if (!readable || timer) return;
		let read: (() => EngineUse[] | null | Promise<EngineUse[] | null>) | undefined;
		let detect = createLoadDetector();
		let reading = false;

		async function tick() {
			if (!wanted()) {
				detect = createLoadDetector();
				busy = false;
				return;
			}
			if (reading) return;
			reading = true;
			try {
				read ??= process.platform === "linux" ? openLinuxGpu(ownPrograms) : await openGpuCounter();
				const items = await read();
				if (!wanted()) return;
				const next = detect(items && heaviestProgram(items, ownPrograms()), performance.now());
				if (next === busy) return;
				busy = next;
			} catch {
				logError("gpu", "não foi possível ler o uso da placa de vídeo");
				gpuMonitor.stop();
				readable = false;
				busy = false;
			} finally {
				reading = false;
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
