import { createHash } from "node:crypto";

export const REFUSED_WAIT = 30 * 60_000;

/** The device and the password, whatever the channel: a DVR locks the user, not the channel. */
export function gateKey(source: string): string {
	let identity = source;
	if (URL.canParse(source)) {
		const { hostname, username, password } = new URL(source);
		identity = JSON.stringify([hostname, username, password]);
	}
	return createHash("sha256").update(identity).digest("hex");
}

/**
 * Wrong passwords lock the user of a DVR, and every channel has the same one. After a refusal nobody tries
 * again for 30 minutes, and until a password is known to work the cameras of the device go one at a time.
 */
export function createGate(now = Date.now) {
	const refusals = new Map<string, number>();
	const working = new Set<string>();
	const queues = new Map<string, Promise<void>>();

	return {
		/** Until when nobody may try, or null. */
		blocked(key: string): number | null {
			const until = refusals.get(key);
			if (until === undefined) return null;
			if (until > now()) return until;
			refusals.delete(key);
			return null;
		},
		refuse(key: string) {
			working.delete(key);
			refusals.set(key, now() + REFUSED_WAIT);
		},
		accept(key: string) {
			working.add(key);
			refusals.delete(key);
		},
		/** The password may have changed since. */
		doubt: (key: string) => void working.delete(key),
		/** The camera was edited, or the user asked to try again. */
		forget: (key: string) => void refusals.delete(key),
		/** Call what it returns when the answer is known. */
		async turn(key: string): Promise<() => void> {
			if (working.has(key)) return () => {};
			const before = queues.get(key);
			let done = () => {};
			const mine = new Promise<void>((resolve) => {
				done = resolve;
			});
			const last = (before ?? Promise.resolve()).then(() => mine);
			queues.set(key, last);
			void last.then(() => {
				if (queues.get(key) === last) queues.delete(key);
			});
			await before;
			return done;
		},
	};
}
export type Gate = ReturnType<typeof createGate>;
