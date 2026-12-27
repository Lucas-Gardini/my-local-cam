import { trust } from "./ipc/guard";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserWindow, screen } from "electron";
import type { WindowBounds } from "./storage/applicationStore";
import { placeMain } from "./windowPlacement";

const currentDir = dirname(fileURLToPath(import.meta.url));

/** Same isolation for every window of the app. */
export const webPreferences = {
	preload: join(currentDir, "../preload/index.cjs"),
	contextIsolation: true,
	nodeIntegration: false,
	sandbox: true,
	devTools: Boolean(process.env.ELECTRON_RENDERER_URL),
};

export function loadRenderer(window: BrowserWindow, hash = ""): void {
	trust(window.webContents);
	window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	window.webContents.on("will-navigate", (event) => event.preventDefault());
	if (process.env.ELECTRON_RENDERER_URL) {
		void window.loadURL(process.env.ELECTRON_RENDERER_URL + (hash && `#${hash}`));
	} else {
		void window.loadFile(join(currentDir, "../renderer/index.html"), { hash });
	}
}

export function createMainWindow(bounds?: WindowBounds): BrowserWindow {
	// The monitor used last time may be gone, and Windows does not bring the window back.
	const { x, y, width = 1280, height = 800 } = bounds ?? {};
	const place =
		x === undefined || y === undefined
			? { width, height }
			: placeMain({ x, y, width, height }, screen.getAllDisplays(), screen.getPrimaryDisplay());
	const window = new BrowserWindow({
		...place,
		minWidth: 800,
		minHeight: 500,
		backgroundColor: "#09090b",
		show: false,
		autoHideMenuBar: true,
		frame: false,
		webPreferences,
	});

	if (bounds?.maximized) {
		window.maximize();
	}

	window.once("ready-to-show", () => window.show());

	loadRenderer(window);

	return window;
}
