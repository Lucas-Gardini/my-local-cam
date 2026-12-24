import { guarded as ipcMain } from "./guard";
import type { ImportResult } from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { importedCameraListSchema } from "@shared/schemas";
import { importCameras } from "../cameras/cameraRepository";
import { synchronizeCameras } from "./cameraHandlers";

export function registerImportHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.camerasImportJson, async (_event, json: string): Promise<ImportResult> => {
		let parsedJson: unknown;
		try {
			if (typeof json !== "string") throw new Error();
			parsedJson = JSON.parse(json);
		} catch {
			throw new Error("JSON inválido: verifique a sintaxe do texto colado.");
		}

		const imported = importedCameraListSchema.parse(parsedJson);
		const result = await importCameras(imported);
		if (result.imported > 0) {
			result.pending = !(await synchronizeCameras());
		}
		return result;
	});
}
