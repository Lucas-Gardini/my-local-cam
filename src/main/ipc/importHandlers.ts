import { ipcMain } from "electron";
import type { ImportResult } from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { importedCameraListSchema } from "@shared/schemas";
import { importCameras } from "../cameras/cameraRepository";
import { restartBridge } from "./bridgeHandlers";

export function registerImportHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.camerasImportJson, async (_event, json: string): Promise<ImportResult> => {
		let parsedJson: unknown;
		try {
			parsedJson = JSON.parse(json);
		} catch {
			throw new Error("JSON inválido: verifique a sintaxe do texto colado.");
		}

		const imported = importedCameraListSchema.parse(parsedJson);
		const result = await importCameras(imported);
		if (result.imported > 0) {
			await restartBridge();
		}
		return result;
	});
}
