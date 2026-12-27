import type { PlaybackState } from "@shared/recordings";
import { connectDvr, type DvrConnection, DvrError, type DvrTarget, type Frame, FrameReader, type RecordedFile } from "./dvr";

/** Bytes waiting for their time. Above it the DVR is asked to hold. */
const FULL = 8 * 1024 * 1024;
/** A full frame may come a little before the time asked for. */
const EARLY = 15;
const DEFAULT_FPS = 25;

type Sink = (data: Buffer) => void;
const wait = (time: number, signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		const timer = setTimeout(done, time);
		function done() {
			clearTimeout(timer);
			signal.removeEventListener("abort", done);
			resolve();
		}
		if (signal.aborted) done();
		else signal.addEventListener("abort", done);
	});

/** Plays the files of a day one after the other. The DVR is only connected while someone receives the video. */
export class Playback {
	private status: PlaybackState["status"] = "paused";
	private at = 0;
	private error: DvrError | null = null;
	private sink: Sink | null = null;
	private run: AbortController | null = null;

	constructor(
		private readonly target: DvrTarget,
		private readonly files: RecordedFile[],
	) {}

	state(): PlaybackState {
		return {
			status: this.status,
			at: this.at,
			...(this.error && { reason: this.error.reason, message: this.error.message }),
		};
	}

	/** From the time given, or from where it was. */
	play(at = this.at): void {
		this.halt();
		this.at = at;
		this.error = null;
		this.status = "opening";
		this.start();
	}
	pause(): void {
		this.halt();
		if (this.status === "opening" || this.status === "playing") this.status = "paused";
	}
	close(): void {
		this.halt();
		this.sink = null;
		this.status = "paused";
	}
	attach(sink: Sink): () => void {
		this.sink = sink;
		if (this.status === "opening" || this.status === "playing") {
			this.halt();
			this.start();
		}
		return () => {
			if (this.sink !== sink) return;
			this.sink = null;
			this.halt();
		};
	}

	private halt() {
		this.run?.abort();
		this.run = null;
	}
	private start() {
		if (!this.sink) return;
		const run = new AbortController();
		this.run = run;
		this.advance(run.signal).catch((error) => {
			if (run.signal.aborted) return;
			this.halt();
			this.status = "failed";
			this.error = error instanceof DvrError ? error : new DvrError("unknown");
		});
	}

	private async advance(signal: AbortSignal) {
		let fast = false;
		while (!signal.aborted) {
			const file = this.files.find(({ to }) => to > this.at);
			if (!file) {
				this.status = "ended";
				return;
			}
			this.at = Math.max(this.at, file.from);
			const connection = await connectDvr(this.target);
			const stop = () => connection.close();
			if (signal.aborted) return stop();
			signal.addEventListener("abort", stop);
			try {
				const finished = await this.playFile(connection, file, fast, signal);
				if (signal.aborted) return;
				if (finished) this.at = file.to;
				// This DVR ignores the time: from here on, skip through the file as fast as it goes.
				else fast = true;
			} finally {
				signal.removeEventListener("abort", stop);
				stop();
			}
		}
	}

	/** False when the DVR started from the beginning of the file instead of the time asked for. */
	private async playFile(connection: DvrConnection, file: RecordedFile, fast: boolean, signal: AbortSignal): Promise<boolean> {
		const start = this.at;
		const reader = new FrameReader();
		const frames: Frame[] = [];
		let bytes = 0;
		let held = false;
		let ended = false;
		let failure: DvrError | undefined;
		let wake = () => {};
		await connection.play(file, start, fast, {
			data(payload) {
				for (const frame of reader.feed(payload)) {
					frames.push(frame);
					bytes += frame.data.length;
				}
				if (!held && bytes > FULL) {
					held = true;
					connection.pause();
				}
				wake();
			},
			end(error) {
				ended = true;
				failure = error;
				wake();
			},
		});
		const abort = () => wake();
		signal.addEventListener("abort", abort);
		try {
			let step = 1000 / DEFAULT_FPS;
			let due = 0;
			let shown = false;
			while (!signal.aborted) {
				const frame = frames.shift();
				if (!frame) {
					if (failure) throw failure;
					if (ended) return true;
					await new Promise<void>((resolve) => {
						wake = resolve;
					});
					continue;
				}
				bytes -= frame.data.length;
				if (held && bytes < FULL / 4) {
					held = false;
					connection.resume();
				}
				if (!shown) {
					// Nothing can be shown before a full frame.
					if (frame.kind !== "key") continue;
					// A date outside the file says nothing about the place.
					const known = frame.at !== undefined && frame.at >= file.from - EARLY && frame.at <= file.to;
					if (known && Number(frame.at) < start - (fast ? 0 : EARLY)) {
						if (!fast) return false;
						continue;
					}
					shown = true;
					due = performance.now();
				}
				if (frame.kind === "key") {
					if (frame.fps) step = 1000 / frame.fps;
					if (frame.at !== undefined && frame.at >= this.at - EARLY && frame.at <= file.to) this.at = frame.at;
				}
				if (frame.kind === "key" || frame.kind === "delta") {
					const early = due - performance.now();
					if (early > 0) await wait(early, signal);
					// After a delay, go on from now instead of rushing.
					else if (early < -1000) due = performance.now();
					due += step;
					if (signal.aborted) break;
					if (frame.kind === "delta") this.at = Math.min(file.to, this.at + step / 1000);
					this.status = "playing";
				}
				this.sink?.(frame.data);
			}
			return true;
		} finally {
			signal.removeEventListener("abort", abort);
		}
	}
}
