import type { Orientation } from "./orientation";

export interface ImportedCamera {
	authorizedRtspHost?: string;
	name: string;
	xaddrs: string;
	username: string;
	password: string;
	low_quality_url: string;
	high_quality_url: string;
}

export type CameraSourceType = "rtsp" | "onvif" | "dvrip" | "http" | "tapo" | "usb";
export type CameraFitMode = "cover" | "contain";

export interface UsbCaptureStatus {
	available: boolean;
	mode: "v4l2" | "ffmpeg" | "missing";
	/** Present when mode === "missing" ("ffmpeg não instalado"). */
	message?: string;
}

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
	/** Absent while the picture is shown as it comes. */
	orientation?: Orientation;
	/** What the device calls itself in an ONVIF search. Finds it again when the IP changes. */
	deviceId?: string;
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
	/** PTZ can be asked. The camera may still answer that it has none. */
	ptz?: boolean;
	id: string;
	name: string;
	enabled: boolean;
	fitMode: CameraFitMode;
	orientation: Orientation;
	/** The app knows how to look for it if the IP changes. */
	findable: boolean;
	/** What the DVR recorded can be watched here. */
	recordings: boolean;
	/** Set when a USB webcam cannot run because FFmpeg is not installed. */
	captureUnavailable?: "ffmpeg-missing";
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

export interface TestPicture {
	/** As in "H.264". */
	codec: string | null;
	/** A single frame in MP4 or JPEG. */
	frame: Uint8Array | null;
	format?: "jpeg";
}

export interface CameraTestResult {
	ok: boolean;
	status: CameraStatus;
	message: string;
	low?: TestPicture;
	high?: TestPicture;
	/** SD and HD are the same stream. */
	same?: boolean;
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

/** Something that answered the search in the local network. */
export interface FoundDevice {
	kind: "onvif" | "xm";
	host: string;
	/** Ready for the form. An XMEye address points to the first channel. */
	address: string;
	name: string | null;
	model: string | null;
	/** Only when the device says it. */
	channels: number | null;
	/** Names of the cameras already registered at this address. */
	registered: string[];
}

/** Where a camera that stopped answering is now. */
export type CameraSearch =
	| {
			state: "moved";
			from: string;
			to: string;
			/** Other cameras of the same device, which move together. */
			others: string[];
	  }
	| { state: "same" | "ambiguous" | "missing" };

export interface PtzPositions {
	positions: { token: string; name: string }[];
	/** Whether the camera has a home position. */
	home: boolean;
}

/** Speeds from -1 to 1. Positive is right, up and closer. */
export interface PtzMove {
	x: number;
	y: number;
	zoom: number;
}

export interface PtzCapabilities {
	panTilt: boolean;
	zoom: boolean;
	/** XMEye does not say whether the camera turns. */
	unconfirmed?: boolean;
}
