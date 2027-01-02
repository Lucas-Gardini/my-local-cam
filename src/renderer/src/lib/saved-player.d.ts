import type { SavedDay, SavedPiece } from "@shared/savedRecordings";

export interface SavedState {
	status: "opening" | "playing" | "paused" | "ended" | "failed";
	/** It stopped in the middle because the video did not arrive yet. */
	waiting: boolean;
	/** On the clock of the server. */
	at: number;
	/** `format`: this device cannot show it. `lost`: the file did not arrive, or is gone. */
	reason?: "format" | "lost";
	/** Whether the file has sound. */
	audio: boolean;
	muted: boolean;
}
export interface ReplayState {
	day: SavedDay | null;
	received: number;
	player: SavedState | null;
	/** Looking for what has just been recorded. */
	busy: boolean;
	/** `recording`: too recent to be seen. `nothing`: no recording after that time. */
	problem: "recording" | "nothing" | Error | null;
	/** The day could not be read. */
	failure: Error | null;
}
export interface Replay {
	/** The clock of the server. */
	now(): number;
	play(at: number, options?: { following?: boolean; refresh?: boolean }): Promise<void>;
	load(day: string): Promise<void>;
	refresh(): Promise<void>;
	toggle(): void;
	mute(value: boolean): void;
	dispose(): void;
}
export function startAt(pieces: Pick<SavedPiece, "from" | "to">[], at: number): { index: number; offset: number } | null;
export function createReplay(options: {
	/** One plays while the other gets the next file ready. */
	videos: [HTMLVideoElement, HTMLVideoElement];
	address(piece: SavedPiece): string;
	read(day: string): Promise<SavedDay>;
	cut(): Promise<void>;
	/** Always the same object. */
	onChange(state: ReplayState): void;
	/** Without it, the next file only opens when its turn comes, for a device with a single decoder. */
	ahead?: boolean;
}): Replay;
