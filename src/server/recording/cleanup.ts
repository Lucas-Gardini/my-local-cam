import type { Segment } from "./catalog";

export const GB = 1024 ** 3;
const MIN_FREE = 10 * GB;
const MIN_SHARE = 0.05;

export const floorOf = (total: number) => Math.max(MIN_FREE, total * MIN_SHARE);

interface Situation {
	free: number;
	total: number;
	/** Only the disk of the system has one. */
	limit: number | null;
	/** By this service, with what is still being recorded. */
	used: number;
	segments: Segment[];
	isProtected(segment: Segment): boolean;
}

/** The oldest go first, no matter the camera. `stuck`: more is needed, and nothing else can go. */
export function toDelete({ free, total, limit, used, segments, isProtected }: Situation): { remove: Segment[]; stuck: boolean } {
	let missing = Math.max(floorOf(total) - free, limit === null ? 0 : used - limit);
	const remove: Segment[] = [];
	if (missing <= 0) return { remove, stuck: false };
	for (const segment of segments.toSorted((a, b) => a.from - b.from)) {
		if (missing <= 0) break;
		if (isProtected(segment)) continue;
		remove.push(segment);
		missing -= segment.size;
	}
	return { remove, stuck: missing > 0 };
}
