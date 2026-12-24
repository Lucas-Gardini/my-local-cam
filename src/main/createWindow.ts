import { trust } from "./ipc/guard";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserWindow } from "electron";
import type { WindowBounds } from "./storage/applicationStore";

const currentDir = dirname(fileURLToPath(import.meta.url));

export function createMainWindow(bounds?: WindowBounds): BrowserWindow {
	const window = new BrowserWindow({
		width: bounds?.width ?? 1280,
		height: bounds?.height ?? 800,
		x: bounds?.x,
		y: bounds?.y,
		minWidth: 800,
		minHeight: 500,
		backgroundColor: "#09090b",
		show: false,
		autoHideMenuBar: true,
		frame: false,
		webPreferences: {
			preload: join(currentDir, "../preload/index.cjs"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			devTools: Boolean(process.env.ELECTRON_RENDERER_URL),
		},
	});

	trust(window.webContents);
	window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	window.webContents.on("will-navigate", (event) => event.preventDefault());
	if (bounds?.maximized) {
		window.maximize();
	}

	window.once("ready-to-show", () => window.show());

	if (process.env.ELECTRON_RENDERER_URL) {
		void window.loadURL(process.env.ELECTRON_RENDERER_URL);
	} else {
		void window.loadFile(join(currentDir, "../renderer/index.html"));
	}

	return window;
}
