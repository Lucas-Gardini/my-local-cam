import { t } from "@shared/i18n";
import { commands } from "../commands";
import { z } from "zod";
import { cameraErrorMessage } from "../cameras/destinations";
import { publish } from "../events";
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
		publish("data");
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
		.then((learned) => learned && publish("data"))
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
	commands.handle(IPC_CHANNELS.camerasDiscover, async () => {
		const found = await searchDevices();
		// The search also teaches who the registered cameras are.
		publish("data");
		return found;
	});
	commands.handle(IPC_CHANNELS.camerasCancelDiscovery, () => cancelDiscovery());
	commands.handle(IPC_CHANNELS.camerasFindAgain, (_caller, id: unknown) => findAgain(cameraId.parse(id)));
	commands.handle(IPC_CHANNELS.camerasConfirmMove, (_caller, id: unknown, to: unknown) =>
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
	commands.handle(IPC_CHANNELS.camerasPtzCapabilities, async (_caller, id: unknown) => {
		try {
			return await ptzCapabilities(camera(id));
		} catch {
			throw new Error(t("Não foi possível consultar o PTZ."));
		}
	});
	commands.handle(IPC_CHANNELS.camerasPtz, async (_caller, id: unknown, move: unknown) => {
		try {
			await ptz(camera(id), ptzMoveSchema.nullable().parse(move));
		} catch {
			throw new Error(t("Falha no comando PTZ."));
		}
	});
	commands.handle(IPC_CHANNELS.camerasPtzPositions, (_caller, id: unknown) => ptzPositions(camera(id)));
	commands.handle(IPC_CHANNELS.camerasPtzGoTo, (_caller, id: unknown, token: unknown) =>
		ptzGoTo(camera(id), z.string().max(256).nullable().parse(token)),
	);
	commands.handle(IPC_CHANNELS.camerasPtzSavePosition, (_caller, id: unknown, name: unknown, replace: unknown) =>
		ptzSavePosition(camera(id), ptzPositionNameSchema.parse(name), z.boolean().parse(replace)),
	);
	commands.handle(IPC_CHANNELS.camerasList, (): CameraViewModel[] => listCameras().map(toViewModel));
	commands.handle(IPC_CHANNELS.camerasCreate, (_caller, input: unknown) =>
		mutate(async () => (await createCamera(parseInput(input))).id),
	);
	commands.handle(
		IPC_CHANNELS.camerasGetEditable,
		(_caller, id: unknown): CameraEditableFields => getEditableFields(cameraId.parse(id)),
	);
	commands.handle(IPC_CHANNELS.camerasUpdate, (_caller, id: unknown, input: unknown) =>
		mutate(async () => {
			const { camera, alsoUpdated } = await updateDevice(cameraId.parse(id), parseInput(input));
			return { id: camera.id, alsoUpdated };
		}),
	);
	commands.handle(IPC_CHANNELS.camerasSetFitMode, (_caller, id: unknown, rawFitMode: unknown) => {
		const fitMode: CameraFitMode = cameraFitModeSchema.parse(rawFitMode);
		return toViewModel(setCameraFitMode(cameraId.parse(id), fitMode));
	});
	commands.handle(IPC_CHANNELS.camerasSetOrientation, (_caller, id: unknown, orientation: unknown) =>
		toViewModel(setCameraOrientation(cameraId.parse(id), orientationSchema.parse(orientation))),
	);
	commands.handle(IPC_CHANNELS.camerasReorder, (_caller, ids: unknown) => {
		reorderCameras(z.array(cameraId).max(1000).parse(ids));
	});
	commands.handle(IPC_CHANNELS.camerasSetEnabled, (_caller, id: unknown, enabled: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			setCameraEnabled(key, z.boolean().parse(enabled));
			return key;
		}),
	);
	commands.handle(IPC_CHANNELS.camerasRemove, (_caller, id: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			removeCamera(key);
			return key;
		}),
	);
	commands.handle(IPC_CHANNELS.camerasRestore, (_caller, id: unknown) =>
		mutate(async () => {
			const key = cameraId.parse(id);
			restoreCamera(key);
			return key;
		}),
	);
	commands.handle(IPC_CHANNELS.camerasCheck, (_caller, id: unknown) => checkCamera(cameraId.parse(id)));
	commands.handle(IPC_CHANNELS.camerasTest, (_caller, input: unknown, id?: unknown) =>
		testCameraInput(parseInput(input), cameraId.optional().parse(id)),
	);
	commands.handle(IPC_CHANNELS.camerasUsbCaptureStatus, async (_caller, forceRefresh?: unknown) => {
		const refresh = z.boolean().optional().parse(forceRefresh);
		const status = await go2rtcService.getUsbCaptureStatus(refresh);
		if (refresh) publish("data");
		return status;
	},
	);
	commands.handle(IPC_CHANNELS.camerasDvrChannels, async (_caller, raw: unknown) => {
		const input = dvrInputSchema.parse(raw);
		try {
			return { ok: true, channels: await listDvrChannels(input) };
		} catch (error) {
			return { ok: false, message: cameraErrorMessage(error) };
		}
	});
	commands.handle(IPC_CHANNELS.camerasTestChannel, (_caller, input: unknown) =>
		testCameraInput(parseInput(input), undefined, true),
	);
	commands.handle(IPC_CHANNELS.camerasReconnect, (_caller, id: unknown) =>
		mutate(async () => (await reconnectCamera(cameraId.parse(id))).id),
	);
	commands.handle(IPC_CHANNELS.camerasSync, () => synchronizeCameras());
}
