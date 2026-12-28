import type { FailureReason } from "./streamFailure";

export const HISTORY_DAYS = 30;

/** What a page knows about one camera. Without an open video there is no entry. */
export interface CameraReport {
	cameraId: string;
	on: boolean;
	/** For how long it has been without an image, in milliseconds. */
	downFor: number;
	reason: FailureReason | null;
}

export interface CameraFall {
	from: number;
	/** Null while it is still down. */
	to: number | null;
	/** False when the video was closed before the image came back. */
	recovered: boolean;
	reason: FailureReason | null;
}

export interface CameraHistory {
	cameraId: string;
	name: string;
	/** When it started to be observed, within the last days. */
	since: number;
	/** Most recent first. */
	falls: CameraFall[];
	fallCount: number;
	/** Milliseconds, from `since` until now. */
	time: { on: number; off: number; notOpen: number; closed: number };
}
