import { commands } from "../commands";
import { assertUnlocked } from "./lock";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { listResolvedCameras } from "../cameras/cameraRepository";
import { go2rtcBaseUrl, go2rtcService } from "../bridge/go2rtcService";

export async function restartBridge(): Promise<void> {
	assertUnlocked();
	await go2rtcService.restart(listResolvedCameras());
}

export async function syncBridge(): Promise<void> {
	assertUnlocked();
	const cameras = listResolvedCameras();
	if (go2rtcService.getStatus().state === "stopped") return go2rtcService.start(cameras);
	await go2rtcService.sync(cameras);
}

export function registerBridgeHandlers(): void {
	commands.handle(IPC_CHANNELS.bridgeGetBaseUrl, () => go2rtcBaseUrl());
	commands.handle(IPC_CHANNELS.bridgeRestart, () => restartBridge());
	commands.handle(IPC_CHANNELS.bridgeGetStatus, () => go2rtcService.getStatus());
}
