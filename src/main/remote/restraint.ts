/** How much of something may be asked: `most` at once, and after that only `perSecond`. */
export function createBudget(perSecond: number, most: number, now: () => number = Date.now) {
	let left = most;
	let last = now();
	const refill = () => {
		const at = now();
		left = Math.min(most, left + (Math.max(0, at - last) * perSecond) / 1000);
		last = at;
		return left;
	};
	return {
		/** False when there is not that much left. */
		spend(cost = 1): boolean {
			if (refill() < cost) return false;
			left -= cost;
			return true;
		},
		/** Nothing to remember: the same as a new one. */
		full: () => refill() >= most,
	};
}

/** Who asked, and may have gone away since. */
export interface Asker {
	ended: boolean;
}
interface Known<T> {
	version: string;
	answer: Promise<T | null>;
	until: number;
	askers: Set<Asker>;
}
/**
 * One question at a time about each camera, shared by whoever arrives during it, and the answer is good for the time
 * that `keep` says. `ask` gets whether somebody still wants it, and returns undefined when it gave up without asking.
 */
export function createShared<T>(keep: (answer: T) => number, now: () => number = Date.now) {
	const known = new Map<string, Known<T>>();
	return (key: string, version: string, asker: Asker, ask: (wanted: () => boolean) => Promise<T | undefined>): Promise<T | null> => {
		const found = known.get(key);
		if (found?.version === version && now() < found.until) {
			for (const other of found.askers) if (other.ended) found.askers.delete(other);
			found.askers.add(asker);
			return found.answer;
		}
		const askers = new Set([asker]);
		const mine: Known<T> = { version, askers, until: Number.POSITIVE_INFINITY, answer: Promise.resolve(null) };
		known.set(key, mine);
		mine.answer = ask(() => [...askers].some(({ ended }) => !ended)).then(
			(answer) => {
				mine.until = answer === undefined ? 0 : now() + keep(answer);
				askers.clear();
				return answer ?? null;
			},
			(error) => {
				mine.until = 0;
				askers.clear();
				throw error;
			},
		);
		return mine.answer;
	};
}
