import { ipcMain } from "electron";
import type {
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraTestResult,
	CameraViewModel,
} from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { cameraFitModeSchema, cameraInputSchema } from "@shared/schemas";
import {
	createCamera,
	getEditableFields,
	listCameras,
	reconnectCamera,
	removeCamera,
	setCameraFitMode,
	testCameraInput,
	toViewModel,
	updateCamera,
} from "../cameras/cameraRepository";
import { restartBridge } from "./bridgeHandlers";

function parseInput(raw: unknown): CameraInput {
	return cameraInputSchema.parse(raw);
}

export function registerCameraHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.camerasList, (): CameraViewModel[] => listCameras().map(toViewModel));

	ipcMain.handle(IPC_CHANNELS.camerasCreate, async (_event, rawInput: unknown) => {
		const camera = await createCamera(parseInput(rawInput));
		await restartBridge();
		return toViewModel(camera);
	});

	ipcMain.handle(IPC_CHANNELS.camerasGetEditable, (_event, id: string): CameraEditableFields =>
		getEditableFields(id),
	);

	ipcMain.handle(IPC_CHANNELS.camerasUpdate, async (_event, id: string, rawInput: unknown) => {
		await updateCamera(id, parseInput(rawInput));
		await restartBridge();
	});

	ipcMain.handle(
		IPC_CHANNELS.camerasSetFitMode,
		(_event, id: string, rawFitMode: unknown): CameraViewModel => {
			const fitMode: CameraFitMode = cameraFitModeSchema.parse(rawFitMode);
			return toViewModel(setCameraFitMode(id, fitMode));
		},
	);

	ipcMain.handle(IPC_CHANNELS.camerasRemove, async (_event, id: string) => {
		removeCamera(id);
		await restartBridge();
	});

	ipcMain.handle(IPC_CHANNELS.camerasTest, async (_event, rawInput: unknown): Promise<CameraTestResult> => {
		const input = parseInput(rawInput);
		const result = await testCameraInput(input);
		return {
			ok: result.ok,
			status: result.ok ? "online" : "invalid-source",
			message: result.message,
		};
	});

	ipcMain.handle(IPC_CHANNELS.camerasReconnect, async (_event, id: string) => {
		await reconnectCamera(id);
		await restartBridge();
	});
}
