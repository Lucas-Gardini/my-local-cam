import { DAY, type RecordingSegment } from "@shared/recordings";

const two = (value: number) => String(Math.floor(value)).padStart(2, "0");
/** `10:05:09`. */
export const clock = (at: number) => `${two(at / 3600)}:${two((at % 3600) / 60)}:${two(at % 60)}`;

/** From `10:05` or `10:05:09`. */
export function readClock(text: string): number | null {
	const match = /^(\d\d):(\d\d)(?::(\d\d))?$/.exec(text);
	if (!match) return null;
	const [hour, minute, second] = [match[1], match[2], match[3] ?? "0"].map(Number);
	return hour < 24 && minute < 60 && second < 60 ? hour * 3600 + minute * 60 + second : null;
}

/** The day on the calendar of this computer, moved by whole days. */
export function dayOf(date: Date, move = 0): string {
	const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + move);
	return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}
export function moveDay(day: string, move: number): string {
	const [year, month, date] = day.split("-").map(Number);
	return dayOf(new Date(year, month - 1, date), move);
}

/** Where playing from this time really begins. Null when nothing was recorded after it. */
export function nearest(segments: RecordingSegment[], at: number): number | null {
	const wanted = Math.min(DAY, Math.max(0, at));
	const segment = segments.find(({ to }) => to > wanted);
	return segment ? Math.max(segment.from, wanted) : null;
}

/** Touching pieces of the same kind become one: a day has hundreds of files. */
export function joined(segments: RecordingSegment[]): RecordingSegment[] {
	const result: RecordingSegment[] = [];
	for (const segment of segments) {
		const last = result.at(-1);
		if (last && last.event === segment.event && segment.from - last.to <= 2) last.to = Math.max(last.to, segment.to);
		else result.push({ ...segment });
	}
	return result;
}
