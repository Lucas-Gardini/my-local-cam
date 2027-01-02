import type { SavedDay, SavedPiece } from "@shared/savedRecordings";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createReplay, type Replay, type ReplayState } from "../src/renderer/src/lib/saved-player.js";

/** What the player uses of a `<video>`, with files of 300 s that open at once. */
class FakeVideo extends EventTarget {
	dataset: Record<string, string> = {};
	style: Record<string, string> = {};
	muted = true;
	paused = true;
	readyState = 0;
	duration = 300;
	videoWidth = 320;
	error: unknown = null;
	preload = "";
	time = 0;
	address = "";
	plays = "yes";
	set src(value: string) {
		this.address = value;
		this.readyState = 0;
		this.error = null;
		this.time = 0;
		queueMicrotask(() => {
			if (gone.has(value)) {
				this.error = {};
				return this.say("error");
			}
			this.readyState = 4;
			this.say("loadedmetadata");
		});
	}
	get src() {
		return this.address;
	}
	set currentTime(value: number) {
		this.time = value;
		queueMicrotask(() => this.say("seeked"));
	}
	get currentTime() {
		return this.time;
	}
	say(name: string) {
		this.dispatchEvent(new Event(name));
	}
	canPlayType() {
		return this.plays;
	}
	removeAttribute() {
		this.address = "";
	}
	load() {}
	pause() {
		this.paused = true;
	}
	async play() {
		if (!this.muted && silentOnly) throw Object.assign(new Error(), { name: "NotAllowedError" });
		this.paused = false;
	}
	/** The clock of the video, without waiting for it. */
	reach(time: number) {
		this.time = time;
		this.say(time >= this.duration ? "ended" : "timeupdate");
	}
}
const T0 = 1_800_000_000_000;
const piece = (from: number, video = "avc1"): SavedPiece => ({ file: `${from}.mp4`, from: T0 + from * 1000, to: T0 + (from + 300) * 1000, size: 1, video, audio: "fLaC" });
let gone: Set<string>;
let silentOnly: boolean;
let pieces: SavedPiece[];
let recordingFrom: number | null;
let now: number;
let cut: ReturnType<typeof vi.fn<() => Promise<void>>>;
let videos: [FakeVideo, FakeVideo];
let state: ReplayState;
let replay: Replay;
const settle = async () => {
	for (let i = 0; i < 20; i++) await Promise.resolve();
};
const shown = () => videos.find(({ style }) => style.visibility === "visible") as FakeVideo;

function create(ahead = true) {
	replay = createReplay({
		videos: videos as unknown as [HTMLVideoElement, HTMLVideoElement],
		address: ({ file }) => file,
		read: async (day): Promise<SavedDay> => ({ day, today: day, start: T0, end: T0 + 86_400_000, now: T0 + now * 1000, pieces: [...pieces], protections: [], recordingFrom: recordingFrom === null ? null : T0 + recordingFrom * 1000, oldest: day }),
		cut,
		onChange: (next) => void (state = { ...next }),
		ahead,
	});
}
beforeEach(async () => {
	gone = new Set();
	silentOnly = false;
	pieces = [piece(0), piece(300), piece(900)];
	recordingFrom = null;
	now = 5000;
	cut = vi.fn(async () => {
		if (recordingFrom === null) return;
		pieces.push({ ...piece(recordingFrom), to: T0 + now * 1000 });
		recordingFrom = now;
	});
	videos = [new FakeVideo(), new FakeVideo()];
	create();
	await replay.load("2026-12-31");
});
afterEach(() => replay.dispose());

it("goes to the moment inside the file, and on to the next one, already open", async () => {
	await replay.play(T0 + 100_000);
	await settle();
	expect([shown().src, shown().currentTime, state.player?.status]).toEqual(["0.mp4", 100, "playing"]);
	const before = shown();
	before.reach(290);
	expect(state.player?.at).toBe(T0 + 290_000);
	expect(videos.map(({ src }) => src).sort()).toEqual(["0.mp4", "300.mp4"]);
	before.reach(300);
	await settle();
	expect(shown()).not.toBe(before);
	expect([shown().src, state.player?.status, state.player?.at]).toEqual(["300.mp4", "playing", T0 + 300_000]);
	expect(before.paused).toBe(true);
});

it("jumps over a hole", async () => {
	await replay.play(T0 + 700_000);
	await settle();
	expect([shown().src, state.player?.at]).toEqual(["900.mp4", T0 + 900_000]);
});

it("does not open two files at the same time in a device with one decoder", async () => {
	replay.dispose();
	create(false);
	await replay.load("2026-12-31");
	await replay.play(T0);
	await settle();
	shown().reach(295);
	expect(videos.filter(({ src }) => src)).toHaveLength(1);
	shown().reach(300);
	await settle();
	expect(shown().src).toBe("300.mp4");
	expect(videos.filter(({ src }) => src)).toHaveLength(1);
});

it("closes the current file to show what has just happened", async () => {
	recordingFrom = 4900;
	await replay.play(T0 + 4_950_000);
	await settle();
	expect(cut).toHaveBeenCalledOnce();
	expect([shown().src, shown().currentTime]).toEqual(["4900.mp4", 50]);
});

it("stops at the present instead of cutting the recording into small files", async () => {
	recordingFrom = 1200;
	now = 1230;
	await replay.play(T0 + 1_199_000);
	await settle();
	shown().reach(300);
	await settle();
	expect(cut).not.toHaveBeenCalled();
	expect(state.player?.status).toBe("ended");
	now = 1290;
	replay.toggle();
	await settle();
	expect(cut).toHaveBeenCalledOnce();
	expect(shown().src).toBe("1200.mp4");
});

it("goes on from the next file when the one it wanted was deleted, and tries only once", async () => {
	await replay.play(T0 + 10_000);
	await settle();
	gone.add("300.mp4");
	pieces = [piece(900)];
	shown().reach(300);
	await settle();
	expect([shown().src, state.player?.status]).toEqual(["900.mp4", "playing"]);
	gone.add("900.mp4");
	await replay.load("2026-12-31");
	await replay.play(T0 + 900_000);
	await settle();
	expect([state.player?.status, state.player?.reason]).toEqual(["failed", "lost"]);
});

it("says when the device cannot show the format", async () => {
	pieces = [piece(0, "hvc1")];
	for (const video of videos) video.plays = "";
	await replay.load("2026-12-31");
	await replay.play(T0);
	await settle();
	expect([state.player?.status, state.player?.reason]).toEqual(["failed", "format"]);
});

it("goes on without sound when the phone asks for a touch", async () => {
	await replay.play(T0);
	await settle();
	replay.mute(false);
	expect(state.player?.muted).toBe(false);
	silentOnly = true;
	shown().reach(300);
	await settle();
	expect([state.player?.muted, state.player?.status, shown().muted]).toEqual([true, "playing", true]);
});

it("says there is nothing after that time, and forgets an answer that came late", async () => {
	await replay.play(T0 + 2_000_000);
	expect(state.problem).toBe("nothing");
	const old = replay.play(T0 + 3_000_000);
	await replay.play(T0);
	await old;
	await settle();
	expect([state.problem, state.player?.status]).toEqual([null, "playing"]);
});

it("says when the video stops to wait for the rest, and when it goes on", async () => {
	await replay.play(T0 + 100_000);
	await settle();
	const video = shown();
	expect(state.player?.waiting).toBe(false);
	video.readyState = 2;
	video.say("waiting");
	expect(state.player).toMatchObject({ status: "playing", waiting: true });
	// The clock may still move a little after it.
	video.reach(100.1);
	expect(state.player?.waiting).toBe(true);
	video.readyState = 4;
	video.say("playing");
	expect(state.player).toMatchObject({ status: "playing", waiting: false });
	video.say("waiting");
	video.reach(101);
	expect(state.player?.waiting).toBe(false);
	video.say("waiting");
	replay.toggle();
	expect(state.player).toMatchObject({ status: "paused", waiting: false });
	// The file that is being prepared says nothing.
	videos.find((other) => other !== video)?.say("waiting");
	expect(state.player?.waiting).toBe(false);
});
