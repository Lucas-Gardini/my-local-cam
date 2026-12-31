import { readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { cameraReportsSchema } from "@shared/schemas";
import { go2rtcService } from "../bridge/go2rtcService";
import { listCameras } from "../cameras/cameraRepository";
import { commands } from "../commands";
import { host } from "../host";
import { logError } from "../log";
import { createCameraHistory, historySchema, type StoredHistory, TICK } from "./cameraHistory";

/** The disk hears about it a few times an hour, and when the app closes. */
const SAVE_EVERY = 10 * 60_000;

/** Kept in its own file, on this computer only. */
export function startCameraHistory() {
	const file = path.join(host().dataFolder, "historico.json");
	let stored: StoredHistory | null = null;
	try {
		stored = historySchema.parse(JSON.parse(readFileSync(file, "utf8")));
		// Only now, or undoing a removal would bring the camera back without its past.
		const cameras = new Set(listCameras().map(({ id }) => id));
		for (const id of Object.keys(stored.cameras)) if (!cameras.has(id)) delete stored.cameras[id];
	} catch {
		// The first time, or a damaged file: it starts over.
	}
	const history = createCameraHistory({ stored, unreliable: () => go2rtcService.getStatus().state !== "ready" });
	const known = new Set<string>();

	function save() {
		try {
			writeFileSync(`${file}.tmp`, JSON.stringify(history.toSave()));
			renameSync(`${file}.tmp`, file);
		} catch (error) {
			logError("histórico", error);
		}
	}
	const timers = [setInterval(history.tick, TICK), setInterval(save, SAVE_EVERY)];
	for (const timer of timers) timer.unref();

	commands.handle(IPC_CHANNELS.historyReport, ({ id, onGone }, raw: unknown) => {
		if (!known.has(id)) {
			known.add(id);
			onGone(() => {
				known.delete(id);
				history.forget(id);
			});
		}
		const reports = cameraReportsSchema.parse(raw);
		const cameras = new Set(listCameras().map((camera) => camera.id));
		history.report(id, reports.filter(({ cameraId }) => cameras.has(cameraId)));
	});
	commands.handle(IPC_CHANNELS.historyList, () => history.describe(listCameras()));
	commands.handle(IPC_CHANNELS.historyClear, () => {
		history.clear();
		save();
	});
	return {
		/** From who already knows: in the recording server, the recording itself. */
		report: history.report,
		closeAll: history.closeAll,
		resumed: history.resumed,
		dispose() {
			for (const timer of timers) clearInterval(timer);
			history.closeAll();
			save();
		},
	};
}
