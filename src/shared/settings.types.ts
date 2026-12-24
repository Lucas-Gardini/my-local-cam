export type CameraQuality = "high" | "low";

export interface VisualPreferences {
	adaptive?: boolean;
	theme?: "dark" | "light";
	defaultQuality?: CameraQuality;
}
export interface AppPreferences extends VisualPreferences {
	idleMinutes?: number;
	autostart: boolean;
	defaultQuality: CameraQuality;
	hasUnlockPassword: boolean;
}

export interface UpdatePreferencesInput extends VisualPreferences {
	idleMinutes?: number;
	autostart?: boolean;
	defaultQuality?: CameraQuality;
}
