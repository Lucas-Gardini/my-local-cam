const HOUR = 3_600_000;
const INTERVAL = 24 * HOUR;
const AFTER_FAILURE = HOUR;

const numbers = (version: string) => version.split(".").map(Number);

export function isNewer(candidate: string, current: string): boolean {
	const [a, b] = [numbers(candidate), numbers(current)];
	for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
	return false;
}

/** Only the number is used: links are built by the app, never taken from the answer. */
export function readLatestVersion(release: unknown): string {
	const tag = (release as { tag_name?: unknown } | null)?.tag_name;
	const version = typeof tag === "string" && /^v?(\d{1,6}\.\d{1,6}\.\d{1,6})$/.exec(tag)?.[1];
	if (!version) throw new Error("Resposta inesperada.");
	return version;
}

interface Dependencies {
	version: string;
	/** The user answered the question and kept the automatic check on. */
	enabled(): boolean;
	fetchLatest(): Promise<string>;
	/** A newer version was found. */
	changed(): void;
	now?(): number;
}

export function createUpdateChecker({ version, enabled, fetchLatest, changed, now = Date.now }: Dependencies) {
	let latest: string | null = null;
	let next = Number.NEGATIVE_INFINITY;
	let running: Promise<string | null> | null = null;

	async function run() {
		try {
			const found = await fetchLatest();
			next = now() + INTERVAL;
			const previous = latest;
			latest = isNewer(found, version) ? found : null;
			if (latest && latest !== previous) changed();
			return latest;
		} catch (error) {
			next = now() + AFTER_FAILURE;
			throw error;
		}
	}
	/** Resolves to the newer version, or null when up to date. Rejects without an answer. */
	function check(): Promise<string | null> {
		running ??= run().finally(() => {
			running = null;
		});
		return running;
	}

	return {
		latest: () => latest,
		check,
		async tick() {
			if (enabled() && now() >= next) await check().catch(() => {});
		},
	};
}
