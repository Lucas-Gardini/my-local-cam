import { t } from "@shared/i18n";
/** When a camera lost its image. Lives outside the player so retries don't reset it. */
export type Outage = ReturnType<typeof createOutage>;

export function createOutage() {
	let since: number | null = null;
	let down = false;
	return {
		get since() {
			return since;
		},
		attempt() {
			since ??= performance.now();
		},
		frame() {
			since = performance.now();
			down = false;
		},
		fail() {
			down = true;
		},
		/** Video closed on purpose: only a camera that was already down keeps counting. */
		pause() {
			if (!down) since = null;
		},
	};
}

const outages = new Map<string, Outage>();
export function outageFor(cameraId: string) {
	let outage = outages.get(cameraId);
	if (!outage) {
		outage = createOutage();
		outages.set(cameraId, outage);
	}
	return outage;
}

/** Two largest units, e.g. "2 min e 14 s". */
export function formatElapsed(ms: number) {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	const join = (main: string, rest: number, unit: string) =>
		rest ? `${main}${t(" e {0} ", rest)}${unit}` : main;
	if (days) return join(`${days} d`, hours % 24, "h");
	if (hours) return join(`${hours} h`, minutes % 60, "min");
	if (minutes) return join(`${minutes} min`, seconds % 60, "s");
	return `${seconds} s`;
}
