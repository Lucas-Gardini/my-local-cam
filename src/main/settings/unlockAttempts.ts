import type { UnlockResult } from "@shared/settings.types";

export interface FailedAttempts {
	count: number;
	/** Clock time when the next attempt is accepted. */
	until: number;
}

interface Dependencies {
	read(): FailedAttempts | undefined;
	write(value: FailedAttempts | undefined): void;
	check(password: string): Promise<boolean>;
	now?(): number;
}

const FREE_ATTEMPTS = 2;
const WAITS = [5, 15, 30, 60, 300].map((seconds) => seconds * 1000);
const waitAfter = (count: number) =>
	count <= FREE_ATTEMPTS ? 0 : WAITS[Math.min(count - FREE_ATTEMPTS, WAITS.length) - 1];

/** Growing wait after wrong passwords. It is saved, so reopening the app does not shorten it. */
export function createUnlockAttempts({ read, write, check, now = Date.now }: Dependencies) {
	let queue: Promise<unknown> = Promise.resolve();

	function waitMs(): number {
		const failed = read();
		// A clock that went back must not hold anyone for longer than the wait itself.
		return failed ? Math.min(Math.max(failed.until - now(), 0), waitAfter(failed.count)) : 0;
	}

	async function attempt(password: string): Promise<UnlockResult> {
		const wait = waitMs();
		if (wait) return { ok: false, waitMs: wait };
		if (await check(password)) {
			if (read()) write(undefined);
			return { ok: true, waitMs: 0 };
		}
		const count = (read()?.count ?? 0) + 1;
		write({ count, until: now() + waitAfter(count) });
		return { ok: false, waitMs: waitAfter(count) };
	}

	return {
		waitMs,
		/** One at a time: sending many together must not get around the wait. */
		verify(password: string): Promise<UnlockResult> {
			const result = queue.then(() => attempt(password));
			queue = result.catch(() => {});
			return result;
		},
	};
}
