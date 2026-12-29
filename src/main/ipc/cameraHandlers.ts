import { t } from "@shared/i18n";
import { guarded as ipcMain } from "./guard";
import { z } from "zod";
import { cameraErrorMessage } from "../cameras/destinations";
import { notify } from "./windowHandlers";
import { cancelDiscovery } from "../cameras/discovery";
import { ptz, ptzCapabilities, ptzGoTo, ptzPositions, ptzSavePosition } from "../cameras/devices";
import type {
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraMutation,
	CameraViewModel,
} from "@shared/camera.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { cameraFitModeSchema, cameraInputSchema, dvrInputSchema, orientationSchema, ptzMoveSchema, ptzPositionNameSchema } from "@shared/schemas";
import {
	checkCamera,
	confirmMove,
	createCamera,
	findAgain,
	getEditableFields,
	identifyCameras,
	listCameras,
	reconnectCamera,
	reorderCameras,
	removeCamera,
	restoreCamera,
	searchDevices,
	setCameraEnabled,
	setCameraFitMode,
	setCameraOrientation,
	testCameraInput,
	toViewModel,
	updateDevice,
	listDvrChannels,
} from "../cameras/cameraRepository";
import { go2rtcService } from "../bridge/go2rtcService";
import { syncBridge } from "./bridgeHandlers";

const cameraId = z.string().min(1).max(1024);
function parseInput(raw: unknown): CameraInput {
	return cameraInputSchema.parse(raw);
}

export async function synchronizeCameras() {
	try {
		notify("data");
		await syncBridge();
		learnDevices();
		return true;
	} catch {
		return false;
	}
}

/** In the background: not knowing a device only means the app cannot offer to look for it. */
export function learnDevices(): void {
	void identifyCameras()
		.then((learned) => learned && notify("data"))
		.catch(() => {});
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
	ipcMain.handle(IPC_CHANNELS.camerasDiscover, async () => {
		const found = await searchDevices();
		// The search also teaches who the registered cameras are.
		notify("data");
		return found;
	});
	ipcMain.handle(IPC_CHANNELS.camerasCancelDiscovery, () => cancelDiscovery());
	ipcMain.handle(IPC_CHANNELS.camerasFindAgain, (_event, id: unknown) => findAgain(cameraId.parse(id)));
	ipcMain.handle(IPC_CHANNELS.camerasConfirmMove, (_event, id: unknown, to: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			return { id: key, alsoUpdated: confirmMove(key, z.string().max(64).parse(to)) };
		}),
	);
	function camera(raw: unknown) {
		const id = cameraId.parse(raw);
		const entry = listCameras().find((candidate) => candidate.id === id);
		if (!entry) throw new Error(t("Câmera não encontrada."));
		return entry;
	}
	ipcMain.handle(IPC_CHANNELS.camerasPtzCapabilities, async (_event, id: unknown) => {
		try {
			return await ptzCapabilities(camera(id));
		} catch {
			throw new Error(t("Não foi possível consultar o PTZ."));
		}
	});
	ipcMain.handle(IPC_CHANNELS.camerasPtz, async (_event, id: unknown, move: unknown) => {
		try {
			await ptz(camera(id), ptzMoveSchema.nullable().parse(move));
		} catch {
			throw new Error(t("Falha no comando PTZ."));
		}
	});
	ipcMain.handle(IPC_CHANNELS.camerasPtzPositions, (_event, id: unknown) => ptzPositions(camera(id)));
	ipcMain.handle(IPC_CHANNELS.camerasPtzGoTo, (_event, id: unknown, token: unknown) =>
		ptzGoTo(camera(id), z.string().max(256).nullable().parse(token)),
	);
	ipcMain.handle(IPC_CHANNELS.camerasPtzSavePosition, (_event, id: unknown, name: unknown, replace: unknown) =>
		ptzSavePosition(camera(id), ptzPositionNameSchema.parse(name), z.boolean().parse(replace)),
	);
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
	ipcMain.handle(IPC_CHANNELS.camerasSetOrientation, (_event, id: unknown, orientation: unknown) =>
		toViewModel(setCameraOrientation(cameraId.parse(id), orientationSchema.parse(orientation))),
	);
	ipcMain.handle(IPC_CHANNELS.camerasReorder, (_event, ids: unknown) => {
		reorderCameras(z.array(cameraId).max(1000).parse(ids));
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
	ipcMain.handle(IPC_CHANNELS.camerasUsbCaptureStatus, async (_event, forceRefresh?: unknown) => {
		const refresh = z.boolean().optional().parse(forceRefresh);
		const status = await go2rtcService.getUsbCaptureStatus(refresh);
		if (refresh) notify("data");
		return status;
	},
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
