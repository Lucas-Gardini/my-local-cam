import { t } from "@shared/i18n";
import { commands } from "../commands";
import type { ImportResult } from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { parseCameraImport } from "@shared/cameraImport";
import { importCameras } from "../cameras/cameraRepository";
import { synchronizeCameras } from "./cameraHandlers";

export function registerImportHandlers(): void {
	commands.handle(IPC_CHANNELS.camerasImportJson, async (_caller, json: unknown): Promise<ImportResult> => {
		if (typeof json !== "string") throw new Error(t("JSON inválido."));
		const result = await importCameras(parseCameraImport(json));
		if (result.imported > 0) {
			result.pending = !(await synchronizeCameras());
		}
		return result;
	});
}
