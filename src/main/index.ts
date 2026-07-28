import { app, type BrowserWindow } from "electron";
import { go2rtcService } from "./bridge/go2rtcService";
import { listResolvedCameras } from "./cameras/cameraRepository";
import { createMainWindow } from "./createWindow";
import { registerIpcHandlers } from "./ipc";
import { ensureDefaultLayout } from "./ipc/layoutHandlers";
import { registerWindowHandlers } from "./ipc/windowHandlers";
import { applicationStore } from "./storage/applicationStore";
import { syncAutostart } from "./settings/settingsService";

let mainWindow: BrowserWindow | null = null;
let quitting = false;

async function bootstrap(): Promise<void> {
	registerIpcHandlers();
	syncAutostart();
	ensureDefaultLayout();

	try {
		await go2rtcService.start(listResolvedCameras());
	} catch (error) {
		console.error(
			"[go2rtc] falha ao iniciar bridge de mídia:",
			error instanceof Error ? error.message : error,
		);
	}

	const bounds = applicationStore.getWindowBounds();
	mainWindow = createMainWindow(bounds);
	registerWindowHandlers(mainWindow);

	mainWindow.on("close", () => {
		if (!mainWindow) return;
		const { x, y, width, height } = mainWindow.getBounds();
		applicationStore.setWindowBounds({
			x,
			y,
			width,
			height,
			maximized: mainWindow.isMaximized(),
		});
	});

	mainWindow.on("closed", () => {
		mainWindow = null;
	});
}

async function shutdown(): Promise<void> {
	if (quitting) return;
	quitting = true;
	await go2rtcService.stop();
}

app.whenReady().then(bootstrap);

app.on("window-all-closed", () => {
	void shutdown().finally(() => app.quit());
});

app.on("before-quit", (event) => {
	if (quitting) return;
	event.preventDefault();
	void shutdown().finally(() => app.quit());
});
