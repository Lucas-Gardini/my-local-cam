export interface ImportedCamera {
	authorizedRtspHost?: string;
	name: string;
	xaddrs: string;
	username: string;
	password: string;
	low_quality_url: string;
	high_quality_url: string;
}

export type CameraSourceType = "rtsp" | "onvif" | "dvrip";
export type CameraFitMode = "cover" | "contain";

export interface Camera {
	id: string;
	name: string;

	sourceType: CameraSourceType;
	xaddrs: string;

	username: string;
	password: string;

	lowQualitySource: string | null;
	highQualitySource: string | null;

	enabled: boolean;
	fitMode: CameraFitMode;
	createdAt: string;
	updatedAt: string;
}

export interface ResolvedCamera {
	id: string;
	name: string;
	lowStreamName: string;
	highStreamName: string;
	lowSource: string;
	highSource: string;
}

export type CameraStatus =
	| "idle"
	| "resolving"
	| "connecting"
	| "online"
	| "reconnecting"
	| "offline"
	| "authentication-error"
	| "invalid-source";

/** View model sent to the renderer — never carries source URLs or credentials. */
export interface CameraViewModel {
	onvif?: boolean;
	id: string;
	name: string;
	enabled: boolean;
	fitMode: CameraFitMode;
	lowStreamName: string;
	highStreamName: string;
}

export interface CameraInput {
	authorizedRtspHost?: string;
	name: string;
	xaddrs: string;
	username: string;
	/** Empty string on an update means "keep the currently stored password". */
	password: string;
	lowQualityUrl: string;
	highQualityUrl: string;
	enabled?: boolean;
}

/** Prefill for the edit form — deliberately omits the password. */
export interface CameraEditableFields {
	name: string;
	xaddrs: string;
	username: string;
	lowQualityUrl: string;
	highQualityUrl: string;
	enabled: boolean;
}

export interface CameraTestResult {
	ok: boolean;
	status: CameraStatus;
	message: string;
}

export interface ImportResult {
	pending?: boolean;
	imported: number;
	/** The new cameras. */
	ids: string[];
	skipped: number;
	errors: Array<{ index: number; name: string; message: string }>;
}

export type CameraMutation =
	{ state: "rejected"; message: string } | {
			state: "saved" | "pending";
			id: string;
			/** Other cameras of the same device that received the new password. */
			alsoUpdated?: number;
	  };

export interface DvrInput {
	/** Any channel of the device. */
	xaddrs: string;
	username: string;
	password: string;
	/** XMEye does not say how many channels it has. ONVIF ignores this. */
	count: number;
}

export interface DvrChannel {
	/** As a person counts, from 1. */
	channel: number;
	xaddrs: string;
	registered: boolean;
}

export type PtzAction = "up" | "down" | "left" | "right" | "in" | "out" | "stop";
