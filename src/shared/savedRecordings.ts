/** One file of the recording server. Times are milliseconds since 1970. */
export interface SavedPiece {
	file: string;
	from: number;
	to: number;
	size: number;
	/** As the MP4 calls it: `avc1`, `hvc1`. */
	video: string | null;
	audio: string | null;
}
export interface Protection {
	id: string;
	camera: string;
	from: number;
	to: number;
}
/** A day on the clock of the server. */
export interface SavedDay {
	day: string;
	today: string;
	/** Midnight, and the next one. */
	start: number;
	end: number;
	/** The clock of the server now. */
	now: number;
	/** In order. */
	pieces: SavedPiece[];
	protections: Protection[];
	/** Since when the current file is open. It can only be seen after `cut`. */
	recordingFrom: number | null;
	/** The day of the oldest video that is still kept. */
	oldest: string | null;
}

export interface DownloadState {
	/** One at a time. */
	current: { cameraId: string; done: number; total: number } | null;
	/** Of the last one that ended. */
	last: { id: number; cameraId: string; saved: boolean; message: string } | null;
}
