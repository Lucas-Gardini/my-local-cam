import type { Language } from "./i18n";
export type CameraQuality = "high" | "low";

/** "auto" turns it on only while another program is using the GPU heavily. */
export type AdaptiveMode = boolean | "auto";

export interface VisualPreferences {
	adaptive?: AdaptiveMode;
	theme?: "dark" | "light";
	/** SD in the tiles too small to show the difference. On by default. */
	smallTilesInSd?: boolean;
	defaultQuality?: CameraQuality;
}
/** Machine-local, like the remote access. */
export interface OfflineAlerts {
	cameraIds: string[];
	/** Without an answer for this long. */
	minutes: number;
	/** Also when the camera comes back. */
	back: boolean;
}

/** For a screen dedicated to the cameras. Machine-local. */
export interface PanelPreferences {
	/** Opens in full screen, on every monitor in use. */
	fullscreen: boolean;
	/** Layout of the main window when the app opens. Null is the last one used. */
	layoutId: string | null;
	/** Holds the screen on while Ao vivo is visible. */
	keepAwake: boolean;
	/** From one time to the other, as in "23:00", the screen may turn off. */
	sleepFrom: string | null;
	sleepTo: string | null;
}

/** Windows left out of calls, streams and screenshots. Machine-local. */
export interface HideFromCapture {
	/** Also the windows of the other monitors. */
	main: boolean;
	floating: boolean;
}

export interface MonitorInfo {
	id: number;
	name: string;
	size: string;
	/** Where the main window is. */
	main: boolean;
	chosen: boolean;
}

export interface AppPreferences extends VisualPreferences {
	/** Machine-local. Null follows the system. */
	language: Language | null;
	smallTilesInSd: boolean;
	/** Where photos go without asking. */
	photoFolder: string | null;
	offlineAlerts: OfflineAlerts;
	panel: PanelPreferences;
	/** Opens the windows of the other monitors along with the app. */
	reopenMonitors: boolean;
	hideFromCapture: HideFromCapture;
	/** Whether this system can do it. */
	captureHideable: boolean;
	captureAnswered: boolean;
	idleMinutes?: number;
	/** Locks together with Windows or Linux. */
	lockWithSystem: boolean;
	/** Asks GitHub for the latest version. On by default, but only after the user answers. */
	updateCheck: boolean;
	updateCheckAnswered: boolean;
	/** Whether this system can tell when its screen is locked. */
	systemLockReadable: boolean;
	autostart: boolean;
	defaultQuality: CameraQuality;
	hasUnlockPassword: boolean;
	/** Whether this system can tell how much other programs use the GPU. */
	gpuReadable: boolean;
	gpuBusy: boolean;
}

/** GitHub answered, but not with a version. Anything else is a connection problem. */
export const UPDATE_REFUSED = "O GitHub não aceitou a consulta agora. Tente de novo mais tarde.";

/** `unavailable`: here only the link to the page works. */
export type InstallState =
	| { state: "unavailable" | "idle" | "ready" }
	| { state: "downloading"; progress: number }
	| { state: "failed"; message: string };

export interface UpdateState {
	/** Installed version. */
	version: string;
	/** Newer version found, or null. */
	latest: string | null;
	/** The user already closed the notice of this version. */
	dismissed: boolean;
	install: InstallState;
}

export interface UnlockResult {
	ok: boolean;
	/** Time until the next attempt is accepted. */
	waitMs: number;
}

export interface UpdatePreferencesInput extends VisualPreferences {
	language?: Language | null;
	panel?: PanelPreferences;
	reopenMonitors?: boolean;
	hideFromCapture?: HideFromCapture;
	offlineAlerts?: OfflineAlerts;
	idleMinutes?: number;
	lockWithSystem?: boolean;
	updateCheck?: boolean;
	autostart?: boolean;
	defaultQuality?: CameraQuality;
}
