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

export interface AppPreferences extends VisualPreferences {
	smallTilesInSd: boolean;
	/** Where photos go without asking. */
	photoFolder: string | null;
	offlineAlerts: OfflineAlerts;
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

export interface UpdateState {
	/** Installed version. */
	version: string;
	/** Newer version found, or null. */
	latest: string | null;
	/** The user already closed the notice of this version. */
	dismissed: boolean;
}

export interface UnlockResult {
	ok: boolean;
	/** Time until the next attempt is accepted. */
	waitMs: number;
}

export interface UpdatePreferencesInput extends VisualPreferences {
	offlineAlerts?: OfflineAlerts;
	idleMinutes?: number;
	lockWithSystem?: boolean;
	updateCheck?: boolean;
	autostart?: boolean;
	defaultQuality?: CameraQuality;
}
