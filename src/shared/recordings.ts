import type { FailureReason } from "./streamFailure";

export type RecordingEvent = "continuous" | "motion" | "alarm";
/** In seconds since midnight, on the clock of the DVR. */
export interface RecordingSegment {
	from: number;
	to: number;
	event: RecordingEvent;
}
export type RecordingDay =
	| { ok: true; segments: RecordingSegment[] }
	| { ok: false; reason: FailureReason; message: string };

export interface PlaybackState {
	status: "opening" | "playing" | "paused" | "ended" | "failed";
	/** Seconds since midnight. */
	at: number;
	reason?: FailureReason;
	message?: string;
}

export const DAY = 86_400;
