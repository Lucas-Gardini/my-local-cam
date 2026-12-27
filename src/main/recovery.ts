/** Waits before each reload. As many falls as this within the period and the app stops trying. */
const DELAYS = [500, 2000, 5000, 10_000, 20_000];
const PERIOD = 10 * 60_000;
/** Chromium already waited before calling the page unresponsive. */
const HANG_LIMIT = 15_000;

interface Actions {
	reload(): void;
	/** Too many falls in a row. */
	giveUp(): void;
	/** Ends a page that is stuck, which then arrives here as a fall. */
	kill(): void;
}

/** Brings one window back when its page falls or hangs. No Electron dependency. */
export function createRecovery({ reload, giveUp, kill }: Actions) {
	let falls: number[] = [];
	let pending: ReturnType<typeof setTimeout> | undefined;
	let hang: ReturnType<typeof setTimeout> | undefined;

	function responsive() {
		clearTimeout(hang);
		hang = undefined;
	}
	return {
		gone(reason: string) {
			responsive();
			if (reason === "clean-exit") return;
			clearTimeout(pending);
			const now = Date.now();
			falls = falls.filter((time) => now - time < PERIOD);
			const delay = DELAYS[falls.length];
			if (delay === undefined) {
				giveUp();
				return;
			}
			falls.push(now);
			pending = setTimeout(reload, delay);
		},
		unresponsive() {
			hang ??= setTimeout(() => {
				hang = undefined;
				kill();
			}, HANG_LIMIT);
		},
		responsive,
		/** The user asked for it: start counting again. */
		retry() {
			falls = [];
			reload();
		},
		dispose() {
			clearTimeout(pending);
			responsive();
		},
	};
}
