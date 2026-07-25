import { registerBridgeHandlers } from "./bridgeHandlers";
import { registerCameraHandlers } from "./cameraHandlers";
import { registerImportHandlers } from "./importHandlers";
import { registerLayoutHandlers } from "./layoutHandlers";
import { registerSettingsHandlers } from "./settingsHandlers";

export function registerIpcHandlers(): void {
	registerCameraHandlers();
	registerImportHandlers();
	registerLayoutHandlers();
	registerBridgeHandlers();
	registerSettingsHandlers();
}
