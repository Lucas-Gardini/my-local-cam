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
	autostart: boolean;
	defaultQuality: CameraQuality;
	hasUnlockPassword: boolean;
	/** Whether this system can tell how much other programs use the GPU. */
	gpuReadable: boolean;
	gpuBusy: boolean;
}

export interface UpdatePreferencesInput extends VisualPreferences {
	idleMinutes?: number;
	autostart?: boolean;
	defaultQuality?: CameraQuality;
}
