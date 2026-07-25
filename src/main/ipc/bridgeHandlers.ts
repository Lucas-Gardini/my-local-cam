import { ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { listResolvedCameras } from "../cameras/cameraRepository";
import { go2rtcBaseUrl, go2rtcService } from "../bridge/go2rtcService";

export async function restartBridge(): Promise<void> {
	await go2rtcService.start(listResolvedCameras());
}

export function registerBridgeHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.bridgeGetBaseUrl, () => go2rtcBaseUrl());
	ipcMain.handle(IPC_CHANNELS.bridgeRestart, () => restartBridge());
	ipcMain.handle(IPC_CHANNELS.bridgeGetStatus, () => go2rtcService.getStatus());
}
