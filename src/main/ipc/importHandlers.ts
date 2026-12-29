import { t } from "@shared/i18n";
import { guarded as ipcMain } from "./guard";
import type { ImportResult } from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { parseCameraImport } from "@shared/cameraImport";
import { importCameras } from "../cameras/cameraRepository";
import { synchronizeCameras } from "./cameraHandlers";

export function registerImportHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.camerasImportJson, async (_event, json: string): Promise<ImportResult> => {
		if (typeof json !== "string") throw new Error(t("JSON inválido."));
		const result = await importCameras(parseCameraImport(json));
		if (result.imported > 0) {
			result.pending = !(await synchronizeCameras());
		}
		return result;
	});
}
