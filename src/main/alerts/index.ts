import { type BrowserWindow, Notification } from "electron";
import { listCameras } from "../cameras/cameraRepository";
import { isLocked } from "../ipc/guard";
import { getPreferences } from "../settings/settingsService";
import { createOfflineAlerts, INTERVAL } from "./offlineAlerts";
import { answers } from "./reach";

// Without a reference, the notification can be collected and its click lost.
let shown: Notification | null = null;
let open: () => void = () => {};

/** From this computer, or from the recording server. */
export function showNotice(title: string, body: string): void {
	if (!Notification.isSupported()) return;
	shown = new Notification({ title, body });
	shown.on("click", open);
	shown.show();
}

/** Also with the window minimized, when no video is open. Returns the function that stops it. */
export function startOfflineAlerts(window: () => BrowserWindow | null, elsewhere: () => boolean) {
	open = () => {
		const target = window();
		if (target?.isMinimized()) target.restore();
		target?.focus();
	};
	const alerts = createOfflineAlerts({
		// The server watches its own cameras, and this computer opens no connection to them.
		cameras: () =>
			elsewhere()
				? []
				: listCameras().map(({ id, name, enabled, lowQualitySource }) => ({ id, name, enabled, source: lowQualitySource })),
		settings: () => getPreferences().offlineAlerts,
		isLocked,
		reach: answers,
		show: showNotice,
	});
	const timer = setInterval(() => void alerts.tick().catch(() => {}), INTERVAL);
	timer.unref();
	return () => {
		clearInterval(timer);
		shown = null;
	};
}
