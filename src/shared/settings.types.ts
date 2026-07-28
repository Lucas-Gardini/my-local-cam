export type CameraQuality = "high" | "low";

export interface AppPreferences {
	autostart: boolean;
	defaultQuality: CameraQuality;
	hasUnlockPassword: boolean;
}

export interface UpdatePreferencesInput {
	autostart?: boolean;
	defaultQuality?: CameraQuality;
}
