import type { SavedDay, SavedPiece } from "@shared/savedRecordings";
import { expect, it } from "vitest";
import { startAt } from "../src/renderer/src/lib/saved-player.js";
import { clipped, savedSegments } from "../src/renderer/src/lib/savedPieces";

const start = new Date(2026, 11, 30).getTime();
const second = (at: number) => start + at * 1000;
const piece = (from: number, to: number): SavedPiece => ({ file: `${from}.mp4`, from: second(from), to: second(to), size: 1, video: "avc1", audio: null });
const day = (pieces: SavedPiece[], recordingFrom: number | null = null): SavedDay => ({
	day: "2026-12-30",
	today: "2026-12-30",
	start,
	end: second(86_400),
	now: second(5000),
	pieces,
	protections: [],
	recordingFrom: recordingFrom === null ? null : second(recordingFrom),
	oldest: "2026-12-30",
});

it("shows files that touch as one stretch, and the failures as holes", () => {
	expect(savedSegments(day([piece(-100, 200), piece(200.5, 500), piece(900, 1200)]), second(5000)).map(({ from, to }) => [from, to])).toEqual([
		[0, 500],
		[900, 1200],
	]);
});

it("includes what is still being recorded, up to now and never past the day", () => {
	expect(savedSegments(day([piece(0, 300)], 300.4), second(420))).toEqual([{ from: 0, to: 420, event: "continuous" }]);
	expect(savedSegments(day([], 86_000), second(90_000)).at(-1)?.to).toBe(86_400);
});

it("begins inside the file, or at the next one when nothing was recorded", () => {
	const pieces = [piece(0, 300), piece(300, 600), piece(900, 1200)];
	expect(startAt(pieces, second(450))).toEqual({ index: 1, offset: 150 });
	expect(startAt(pieces, second(300))).toEqual({ index: 1, offset: 0 });
	expect(startAt(pieces, second(700))).toEqual({ index: 2, offset: 0 });
	expect(startAt(pieces, second(1200))).toBeNull();
});

it("shows only the part of a protected period that is in the day", () => {
	expect(clipped(day([]), { from: second(-50), to: second(70) })).toEqual({ from: 0, to: 70 });
});
