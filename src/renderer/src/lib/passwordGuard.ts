type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
interface Refusal {
	/** The names change along with the source, so a corrected password starts over. */
	streams: string;
	until: number;
}

/**
 * go2rtc sends the password twice for each of the two ways it opens a video: four wrong passwords
 * per attempt. Many cameras block the user at about five in half an hour.
 */
const WAIT = 30 * 60_000;
const keyOf = (cameraId: string) => `refused:${cameraId}`;

export type PasswordGuard = ReturnType<typeof createPasswordGuard>;

/** Spaces the attempts after a refused password. Shared by every window, which all use the same camera. */
export function createPasswordGuard(cameraId: string, streams: string, store: Store = localStorage) {
	const key = keyOf(cameraId);
	function read(): Refusal | null {
		try {
			const refusal = JSON.parse(store.getItem(key) ?? "null") as Refusal | null;
			return refusal?.streams === streams ? refusal : null;
		} catch {
			return null;
		}
	}
	const refused = () =>
		store.setItem(key, JSON.stringify({ streams, until: Date.now() + WAIT }));
	return {
		/** Time left before the password may be tried again. */
		remaining() {
			// A clock that moved back must not extend the wait.
			return Math.min(WAIT, Math.max(0, (read()?.until ?? 0) - Date.now()));
		},
		/** Books the retry, so another window doesn't try at the same time. */
		claim() {
			if (read()) refused();
		},
		refused,
		clear() {
			store.removeItem(key);
		},
	};
}

/** The user asked for a new attempt. */
export function forgetRefusal(cameraId: string, store: Store = localStorage) {
	store.removeItem(keyOf(cameraId));
}
