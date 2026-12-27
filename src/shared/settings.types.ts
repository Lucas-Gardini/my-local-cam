export type CameraQuality = "high" | "low";

/** "auto" turns it on only while another program is using the GPU heavily. */
export type AdaptiveMode = boolean | "auto";

export interface VisualPreferences {
	adaptive?: AdaptiveMode;
	theme?: "dark" | "light";
	defaultQuality?: CameraQuality;
}
export interface AppPreferences extends VisualPreferences {
	idleMinutes?: number;
	/** Locks together with Windows or Linux. */
	lockWithSystem: boolean;
	/** Whether this system can tell when its screen is locked. */
	systemLockReadable: boolean;
	autostart: boolean;
	defaultQuality: CameraQuality;
	hasUnlockPassword: boolean;
	/** Whether this system can tell how much other programs use the GPU. */
	gpuReadable: boolean;
	gpuBusy: boolean;
}

export interface UnlockResult {
	ok: boolean;
	/** Time until the next attempt is accepted. */
	waitMs: number;
}

export interface UpdatePreferencesInput extends VisualPreferences {
	idleMinutes?: number;
	lockWithSystem?: boolean;
	autostart?: boolean;
	defaultQuality?: CameraQuality;
}
