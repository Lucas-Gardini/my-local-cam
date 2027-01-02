import type { RecordingWarning } from "./recordingWarnings";

/** `refused`: the server no longer knows this computer. The updates: the two versions do not understand each other. */
export type LinkState = "connecting" | "connected" | "lost" | "refused" | "update-app" | "update-server";

/**
 * `refused`: not a newer version. `install`: the previous version was not touched. `reverted`: the new one did not
 * work, and the previous is back. `broken`: neither works. `unanswered`: the program that installs did not start.
 */
export type UpgradeFailure = "offline" | "origin" | "space" | "refused" | "install" | "reverted" | "broken" | "held" | "interrupted" | "unanswered";
export type UpgradeProgress =
	| { state: "downloading" | "installing" | "done"; version: string }
	| { state: "failed"; version: string; reason: UpgradeFailure };
/** Sent in any `PROTOCOL`: this shape cannot change. */
export interface ServerUpgrade {
	/** Turned on by the administrator, in the server itself. */
	enabled: boolean;
	/** Of the one that is running, or of the last one while it is news. */
	progress: UpgradeProgress | null;
}

export interface ServerState {
	/** The server this computer was paired with. */
	paired: { name: string; address: string } | null;
	/** Whether the cameras on screen are the ones of the server. Only the user changes it. */
	active: boolean;
	/** Null while the cameras of this computer are in use. */
	link: LinkState | null;
	/** How many cameras are registered in this computer. */
	localCameras: number;
	/** The server has no camera yet, and this computer has. */
	canCopy: boolean;
	/** Of the last time it answered. */
	version: string | null;
	/** The newest version this computer knows of. */
	newest: string;
	/** Null when the server is too old to update itself. */
	upgrade: ServerUpgrade | null;
}

/** A computer that controls the server. */
export interface PairedComputer {
	id: string;
	name: string;
	lastSeen: number;
	connected: boolean;
}
export interface PairedComputers {
	computers: PairedComputer[];
	pairing: { code: string; expiresAt: number } | null;
}

/** For the settings: how the recording is going. */
export interface RecordingSummary {
	recording: number;
	cameras: number;
	warnings: RecordingWarning[];
}

export interface DiskView {
	name: string;
	reserve: boolean;
	working: boolean;
	free: number;
	total: number;
	/** Taken by the recordings. */
	used: number;
	/** Only the disk of the system has one. */
	limit: number | null;
}
export interface CameraPlace {
	id: string;
	name: string;
	status: "opening" | "recording" | "failed" | "refused" | "no-disk" | "paused";
	/** Where it records now. */
	disk: string | null;
	/** Null lets the server choose. */
	chosenDisk: string | null;
	sound: boolean;
	/** When the oldest video that is still kept was recorded. */
	oldest: number | null;
}
export interface RecordingPlaces {
	disks: DiskView[];
	cameras: CameraPlace[];
}
