import { app, type BrowserWindow } from "electron";
import type { OpenTarget } from "@shared/ipc.types";
import { z } from "zod";
import { listCameras } from "../cameras/cameraRepository";
import { guarded, isLocked, lockListeners } from "../ipc/guard";
import { applicationStore } from "../storage/applicationStore";
import { layoutTasks, readTarget, resolveTarget, type Target } from "./target";

/** Waits here until the main window, already unlocked, comes for it. */
let pending: Target | null = null;
let main: BrowserWindow | null = null;

/** Chromium changes the order of the arguments it hands over, so they come from `requestSingleInstanceLock`. */
export function askToOpen(argv: unknown): void {
	const parsed = z.array(z.string()).safeParse(argv);
	const target = parsed.success ? readTarget(parsed.data) : null;
	if (!target) return;
	pending = target;
	if (main && !isLocked()) main.webContents.send("session:change", "open");
}

function fillScreen(win: BrowserWindow) {
	const fill = () =>
		void win.webContents
			.executeJavaScript("document.fullscreenElement || document.documentElement.requestFullscreen()", true)
			.catch(() => {});
	if (win.isVisible()) fill();
	else win.once("show", fill);
}

/** With a password, the names only stay in the taskbar while the app is unlocked. */
function updateTaskbar() {
	const hidden = isLocked() && !!applicationStore.getSettings().unlockPasswordHash;
	const items = hidden ? [] : layoutTasks(applicationStore.getLayouts(), process.execPath, app.isPackaged ? [] : [app.getAppPath()]);
	app.setJumpList(items.length ? [{ type: "tasks", items }] : null);
}

export function registerOpening(window: BrowserWindow): void {
	main = window;
	window.once("closed", () => {
		main = null;
	});
	guarded.handle("session:takeTarget", (event): OpenTarget | null => {
		if (!pending || event.sender !== main?.webContents) return null;
		const target = pending;
		pending = null;
		if (target.fullscreen) fillScreen(main);
		return resolveTarget(target, applicationStore.getLayouts(), listCameras());
	});
	// In development it would change the menu of electron.exe itself.
	if (process.platform !== "win32" || process.env.ELECTRON_RENDERER_URL) return;
	updateTaskbar();
	lockListeners.add(updateTaskbar);
	applicationStore.onLayoutsChange(updateTaskbar);
}
