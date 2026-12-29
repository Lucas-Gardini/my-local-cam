import { t } from "@shared/i18n";
import { BrowserWindow, globalShortcut, screen } from "electron";
import { FLOATING_MIN_SIZE, type FloatingBounds } from "@shared/floating.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { updateFloatingInputSchema } from "@shared/schemas";
import { z } from "zod";
import { listCameras, toViewModel } from "../cameras/cameraRepository";
import { loadRenderer, webPreferences } from "../createWindow";
import { guarded, isLocked } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { captureShield } from "../screenCapture";
import { applicationStore } from "../storage/applicationStore";
import { placeFloating } from "./floatingBounds";
import { createFloatingCamera, type FloatingWindow } from "./floatingCamera";

const place = (saved?: FloatingBounds) =>
	placeFloating(saved, screen.getAllDisplays(), screen.getPrimaryDisplay());

/** Time for the page to say goodbye to go2rtc. The window is already hidden. */
const CLOSE_DELAY = 400;

function openWindow(saved: FloatingBounds | undefined, closed: () => void): FloatingWindow {
	const win = new BrowserWindow({
		...place(saved),
		minWidth: FLOATING_MIN_SIZE.width,
		minHeight: FLOATING_MIN_SIZE.height,
		backgroundColor: "#000000",
		title: t("Câmera flutuante"),
		show: false,
		frame: false,
		focusable: false,
		skipTaskbar: true,
		alwaysOnTop: true,
		minimizable: false,
		maximizable: false,
		fullscreenable: false,
		// The user turns the sound on in the settings, never by clicking this window.
		webPreferences: { ...webPreferences, autoplayPolicy: "no-user-gesture-required" },
	});
	captureShield.add(win, "floating");
	let adjusting = false;
	const raise = () => {
		win.setAlwaysOnTop(true, "screen-saver");
		win.moveTop();
	};
	win.setIgnoreMouseEvents(true);
	win.once("ready-to-show", () => {
		if (closing) return;
		if (adjusting) win.show();
		else win.showInactive();
		raise();
	});
	let closing = false;
	const close = () => {
		if (closing) return;
		closing = true;
		closed();
		if (win.isDestroyed()) return;
		win.hide();
		// Killing the page at once would leave its WebRTC connection open in go2rtc until it times out.
		win.webContents.send("session:change", "closing");
		setTimeout(() => {
			if (!win.isDestroyed()) win.destroy();
		}, CLOSE_DELAY);
	};
	win.once("closed", close);
	loadRenderer(win, "flutuante", close);
	return {
		adjust(on) {
			adjusting = on;
			const visible = win.isVisible();
			// Hiding makes Windows give the keyboard back to the previous window. blur() does not.
			if (!on) win.hide();
			win.setIgnoreMouseEvents(!on);
			win.setFocusable(on);
			win.setSkipTaskbar(true); // setFocusable puts the window back in the taskbar
			if (visible && on) win.focus();
			else if (visible) win.showInactive();
			raise();
		},
		bounds: () => win.getBounds(),
		place: (bounds) => win.setBounds(place(bounds)),
		fade: (opacity) => win.setOpacity(opacity),
		close,
	};
}

export function registerFloatingCamera() {
	const floating = createFloatingCamera({
		read: () => applicationStore.getFloating(),
		write: (value) => applicationStore.setFloating(value),
		cameras: () => listCameras().map(toViewModel),
		isLocked,
		changed: () => {
			if (!isLocked()) notify("floating");
		},
		// Electron ignores it on Linux.
		fadeable: process.platform !== "linux",
		shortcuts: {
			register: (shortcut, run) => globalShortcut.register(shortcut, run),
			unregister: (shortcut) => globalShortcut.unregister(shortcut),
		},
		open: openWindow,
	});
	guarded.handle(IPC_CHANNELS.floatingState, () => floating.state());
	guarded.handle(IPC_CHANNELS.floatingUpdate, (_event, input: unknown) =>
		floating.update(updateFloatingInputSchema.parse(input)),
	);
	guarded.handle(IPC_CHANNELS.floatingAdjust, (_event, on: unknown) => floating.adjust(z.boolean().parse(on)));
	const step = z.number().int().min(-100).max(100);
	guarded.handle(IPC_CHANNELS.floatingNudge, (_event, x: unknown, y: unknown, resize: unknown) =>
		floating.nudge(step.parse(x), step.parse(y), z.boolean().parse(resize)),
	);
	screen.on("display-added", floating.reposition);
	screen.on("display-removed", floating.reposition);
	screen.on("display-metrics-changed", floating.reposition);
	floating.start();
	return floating;
}
