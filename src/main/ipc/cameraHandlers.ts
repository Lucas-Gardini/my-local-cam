import { guarded as ipcMain } from "./guard";
import { z } from "zod";
import { cameraErrorMessage } from "../cameras/destinations";
import { notify } from "./windowHandlers";
import { discover, cancelDiscovery, ptz, ptzCapabilities } from "../cameras/devices";
import type {
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraMutation,
	CameraViewModel,
} from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { cameraFitModeSchema, cameraInputSchema, dvrInputSchema } from "@shared/schemas";
import {
	checkCamera,
	createCamera,
	getEditableFields,
	listCameras,
	reconnectCamera,
	removeCamera,
	restoreCamera,
	setCameraEnabled,
	setCameraFitMode,
	testCameraInput,
	toViewModel,
	updateDevice,
	listDvrChannels,
} from "../cameras/cameraRepository";
import { syncBridge } from "./bridgeHandlers";

const cameraId = z.string().min(1).max(1024);
function parseInput(raw: unknown): CameraInput {
	return cameraInputSchema.parse(raw);
}

export async function synchronizeCameras() {
	try {
		notify("data");
		await syncBridge();
		return true;
	} catch {
		return false;
	}
}

async function mutate(write: () => Promise<string | { id: string; alsoUpdated: number }>): Promise<CameraMutation> {
	try {
		const written = await write();
		const result = typeof written === "string" ? { id: written } : written;
		return { ...result, state: (await synchronizeCameras()) ? "saved" : "pending" };
	} catch (error) {
		return { state: "rejected", message: cameraErrorMessage(error) };
	}
}

export function registerCameraHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.camerasDiscover, () => discover());
	ipcMain.handle(IPC_CHANNELS.camerasCancelDiscovery, () => cancelDiscovery());
	function camera(raw: unknown) {
		const id = cameraId.parse(raw);
		const entry = listCameras().find((candidate) => candidate.id === id);
		if (!entry) throw new Error("Câmera não encontrada.");
		return entry;
	}
	ipcMain.handle(IPC_CHANNELS.camerasPtzCapabilities, async (_event, id: unknown) => {
		try {
			return await ptzCapabilities(camera(id));
		} catch {
			throw new Error("Não foi possível consultar o PTZ.");
		}
	});
	ipcMain.handle(IPC_CHANNELS.camerasPtz, async (_event, id: unknown, action: unknown) => {
		try {
			await ptz(camera(id), z.enum(["up", "down", "left", "right", "in", "out", "stop"]).parse(action));
		} catch {
			throw new Error("Falha no comando PTZ.");
		}
	});
	ipcMain.handle(IPC_CHANNELS.camerasList, (): CameraViewModel[] => listCameras().map(toViewModel));
	ipcMain.handle(IPC_CHANNELS.camerasCreate, (_event, input: unknown) =>
		mutate(async () => (await createCamera(parseInput(input))).id),
	);
	ipcMain.handle(
		IPC_CHANNELS.camerasGetEditable,
		(_event, id: unknown): CameraEditableFields => getEditableFields(cameraId.parse(id)),
	);
	ipcMain.handle(IPC_CHANNELS.camerasUpdate, (_event, id: unknown, input: unknown) =>
		mutate(async () => {
			const { camera, alsoUpdated } = await updateDevice(cameraId.parse(id), parseInput(input));
			return { id: camera.id, alsoUpdated };
		}),
	);
	ipcMain.handle(IPC_CHANNELS.camerasSetFitMode, (_event, id: unknown, rawFitMode: unknown) => {
		const fitMode: CameraFitMode = cameraFitModeSchema.parse(rawFitMode);
		return toViewModel(setCameraFitMode(cameraId.parse(id), fitMode));
	});
	ipcMain.handle(IPC_CHANNELS.camerasSetEnabled, (_event, id: unknown, enabled: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			setCameraEnabled(key, z.boolean().parse(enabled));
			return key;
		}),
	);
	ipcMain.handle(IPC_CHANNELS.camerasRemove, (_event, id: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			removeCamera(key);
			return key;
		}),
	);
	ipcMain.handle(IPC_CHANNELS.camerasRestore, (_event, id: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			restoreCamera(key);
			return key;
		}),
	);
	ipcMain.handle(IPC_CHANNELS.camerasCheck, (_event, id: unknown) => checkCamera(cameraId.parse(id)));
	ipcMain.handle(IPC_CHANNELS.camerasTest, (_event, input: unknown, id?: unknown) =>
		testCameraInput(parseInput(input), cameraId.optional().parse(id)),
	);
	ipcMain.handle(IPC_CHANNELS.camerasDvrChannels, async (_event, raw: unknown) => {
		const input = dvrInputSchema.parse(raw);
		try {
			return { ok: true, channels: await listDvrChannels(input) };
		} catch (error) {
			return { ok: false, message: cameraErrorMessage(error) };
		}
	});
	ipcMain.handle(IPC_CHANNELS.camerasTestChannel, (_event, input: unknown) =>
		testCameraInput(parseInput(input), undefined, true),
	);
	ipcMain.handle(IPC_CHANNELS.camerasReconnect, (_event, id: unknown) =>
		mutate(async () => (await reconnectCamera(cameraId.parse(id))).id),
	);
	ipcMain.handle(IPC_CHANNELS.camerasSync, () => synchronizeCameras());
}
