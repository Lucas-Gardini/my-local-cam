export const INTERVALS = [0, 5, 10, 30, 60, 120];

export interface Rotation {
	/** 0 is off. */
	seconds: number;
	/** Layouts left out, so a new one takes part. */
	skip: string[];
}
type Store = Pick<Storage, "getItem" | "setItem">;
const KEY = "rotation";

export function readRotation(store: Store = localStorage): Rotation {
	try {
		const { seconds, skip } = JSON.parse(store.getItem(KEY) ?? "null");
		if (INTERVALS.includes(seconds) && Array.isArray(skip) && skip.every((id) => typeof id === "string"))
			return { seconds, skip };
	} catch {}
	return { seconds: 0, skip: [] };
}

export function saveRotation(rotation: Rotation, store: Store = localStorage): void {
	try {
		store.setItem(KEY, JSON.stringify(rotation));
	} catch {}
}
