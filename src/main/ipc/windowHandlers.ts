import { type BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";

/** Registered once the main window exists (frameless — the renderer draws its own titlebar and needs these to replace the native controls). */
export function registerWindowHandlers(window: BrowserWindow): void {
	ipcMain.handle(IPC_CHANNELS.windowMinimize, () => window.minimize());

	ipcMain.handle(IPC_CHANNELS.windowToggleMaximize, () => {
		if (window.isMaximized()) window.unmaximize();
		else window.maximize();
	});

	ipcMain.handle(IPC_CHANNELS.windowClose, () => window.close());

	ipcMain.handle(IPC_CHANNELS.windowIsMaximized, () => window.isMaximized());

	const notifyMaximizedChange = () => {
		window.webContents.send(IPC_CHANNELS.windowMaximizedChanged, window.isMaximized());
	};
	window.on("maximize", notifyMaximizedChange);
	window.on("unmaximize", notifyMaximizedChange);
}
