import { t } from "@shared/i18n";
import { trust } from "./ipc/guard";
import { logError } from "./log";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserWindow, dialog, screen } from "electron";
import type { WindowBounds } from "./storage/applicationStore";
import { captureShield } from "./screenCapture";
import { createRecovery } from "./recovery";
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

function askToReload(retry: () => void, window: BrowserWindow) {
	void dialog
		.showMessageBox({
			type: "error",
			title: "MyLocalCam",
			message: t("A janela parou de funcionar várias vezes seguidas."),
			detail: t("Suas câmeras e layouts continuam salvos."),
			buttons: [t("Tentar de novo"), t("Fechar")],
			defaultId: 0,
			cancelId: 1,
			noLink: true,
		})
		.then(({ response }) => {
			if (window.isDestroyed()) return;
			if (response === 0) retry();
			else window.destroy();
		});
}

/** The lock lives in the main process, so a page that comes back is still locked. */
function recoverPage(window: BrowserWindow, giveUp?: () => void) {
	const page = window.webContents;
	const recovery = createRecovery({
		reload: () => page.reload(),
		giveUp: () => (giveUp ? giveUp() : askToReload(recovery.retry, window)),
		// In development, a breakpoint also looks like a hang.
		kill: () => process.env.ELECTRON_RENDERER_URL || page.forcefullyCrashRenderer(),
	});
	page.on("render-process-gone", (_event, { reason, exitCode }) => {
		logError("interface", `a página parou: ${reason} (${exitCode})`);
		recovery.gone(reason);
	});
	window.on("unresponsive", recovery.unresponsive);
	window.on("responsive", recovery.responsive);
	window.once("closed", recovery.dispose);
}

export function loadRenderer(window: BrowserWindow, hash = "", giveUp?: () => void): void {
	recoverPage(window, giveUp);
	trust(window.webContents);
	window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	window.webContents.on("will-navigate", (event) => event.preventDefault());
	if (process.env.ELECTRON_RENDERER_URL) {
		void window.loadURL(process.env.ELECTRON_RENDERER_URL + (hash && `#${hash}`));
	} else {
		void window.loadFile(join(currentDir, "../renderer/index.html"), { hash });
	}
}

export function createMainWindow(bounds?: WindowBounds, fullscreen = false): BrowserWindow {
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

	captureShield.add(window, "main");
	if (bounds?.maximized) {
		window.maximize();
	}

	// The same full screen as F11, so the key and the page agree on it. Also after a page that fell comes back.
	const fill = () => {
		if (!fullscreen || !window.isVisible()) return;
		void window.webContents.executeJavaScript("document.documentElement.requestFullscreen()", true).catch(() => {});
	};
	window.once("ready-to-show", () => {
		window.show();
		fill();
	});
	window.webContents.on("did-finish-load", fill);

	loadRenderer(window);

	return window;
}
