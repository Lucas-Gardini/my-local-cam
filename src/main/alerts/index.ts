import { type BrowserWindow, Notification } from "electron";
import { listCameras } from "../cameras/cameraRepository";
import { isLocked } from "../ipc/guard";
import { getPreferences } from "../settings/settingsService";
import { createOfflineAlerts, INTERVAL } from "./offlineAlerts";
import { answers } from "./reach";

/** Also with the window minimized, when no video is open. Returns the function that stops it. */
export function startOfflineAlerts(window: () => BrowserWindow | null) {
	// Without a reference, the notification can be collected and its click lost.
	let shown: Notification | null = null;
	const alerts = createOfflineAlerts({
		cameras: () =>
			listCameras().map(({ id, name, enabled, lowQualitySource }) => ({ id, name, enabled, source: lowQualitySource })),
		settings: () => getPreferences().offlineAlerts,
		isLocked,
		reach: answers,
		show(title, body) {
			if (!Notification.isSupported()) return;
			shown = new Notification({ title, body });
			shown.on("click", () => {
				const target = window();
				if (target?.isMinimized()) target.restore();
				target?.focus();
			});
			shown.show();
		},
	});
	const timer = setInterval(() => void alerts.tick().catch(() => {}), INTERVAL);
	timer.unref();
	return () => {
		clearInterval(timer);
		shown = null;
	};
}
