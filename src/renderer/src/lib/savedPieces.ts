import type { RecordingSegment } from "@shared/recordings";
import type { SavedDay } from "@shared/savedRecordings";
import { joined } from "./recordings";

type Period = { from: number; to: number };

/** From the clock of the server to seconds since the midnight of that day, and never out of it. */
export const clipped = ({ start, end }: SavedDay, { from, to }: Period): Period => ({
	from: (Math.max(from, start) - start) / 1000,
	to: (Math.min(to, end) - start) / 1000,
});

/** What the timeline shows, with the file that is still being recorded. */
export function savedSegments(day: SavedDay, now: number): RecordingSegment[] {
	const periods: Period[] = [...day.pieces];
	if (day.recordingFrom !== null && now > day.recordingFrom) periods.push({ from: day.recordingFrom, to: now });
	return joined(periods.map((period) => ({ ...clipped(day, period), event: "continuous" })));
}
