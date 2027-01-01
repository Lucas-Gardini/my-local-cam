import type { CameraViewModel } from "@shared/camera.types";
import type { CheckResult } from "./cameraSignal";
import type { PasswordGuard } from "./passwordGuard";

export const VALID_FOR = 5 * 60_000;

type Checked = Pick<CameraViewModel, "id" | "enabled" | "lowStreamName" | "highStreamName">;
interface Kept extends CheckResult {
	/** The stream name changes with the source, so an edited camera loses its result. */
	stream: string;
	at: number;
}
export interface ChecksState {
	results: Record<string, Kept>;
	checking: boolean;
	failed: boolean;
}
interface Deps {
	check(id: string): Promise<CheckResult & { refused?: string[] }>;
	guard(camera: Checked): Pick<PasswordGuard, "remaining" | "refused" | "clear">;
	onChange(state: ChecksState): void;
}

/** One short connection per camera, one camera at a time. */
export function createChecks({ check, guard, onChange }: Deps) {
	let state: ChecksState = { results: {}, checking: false, failed: false };
	let cameras: Checked[] = [];
	/** Only the last one asked for goes on. */
	let turn = 0;
	let last = Promise.resolve();
	let expiry: ReturnType<typeof setTimeout> | undefined;

	function change(next: Partial<ChecksState>) {
		state = { ...state, ...next };
		onChange(state);
	}
	const valid = (camera: Checked) => {
		const kept = state.results[camera.id];
		return !!kept && kept.stream === camera.lowStreamName && Date.now() - kept.at < VALID_FOR;
	};
	function expire() {
		clearTimeout(expiry);
		const kept = Object.entries(state.results).filter(([, { at }]) => Date.now() - at < VALID_FOR);
		if (kept.length !== Object.keys(state.results).length) change({ results: Object.fromEntries(kept) });
		if (kept.length) expiry = setTimeout(expire, Math.min(...kept.map(([, { at }]) => at)) + VALID_FOR - Date.now());
	}

	async function work(mine: number, byHand: boolean) {
		const done = new Set<string>();
		const next = () =>
			cameras.find(
				(camera) => camera.enabled && !done.has(camera.id) && (byHand || (!valid(camera) && !guard(camera).remaining())),
			);
		for (let camera = next(); camera && mine === turn; camera = next()) {
			const { id, lowStreamName: stream } = camera;
			done.add(id);
			try {
				const { refused, ...result } = await check(id);
				const at = Date.now();
				const results = { ...state.results, [id]: { ...result, stream, at } };
				if (result.ok) guard(camera).clear();
				// The other channels of a DVR have the same password: trying each one would lock the user.
				for (const other of cameras) {
					if (!refused?.includes(other.id)) continue;
					guard(other).refused();
					done.add(other.id);
					if (other.enabled) results[other.id] = { ...result, stream: other.lowStreamName, at };
				}
				change({ results });
				expire();
			} catch {
				// Removed meanwhile.
				if (!cameras.some((other) => other.id === id)) continue;
				if (mine === turn) change({ failed: true });
				return;
			}
		}
	}

	return {
		cameras(list: Checked[]) {
			cameras = list;
		},
		/** By itself, it skips what is already known and the passwords already refused. */
		run(byHand: boolean) {
			const mine = ++turn;
			change({ checking: true, failed: false, ...(byHand && { results: {} }) });
			last = last
				.then(() => work(mine, byHand))
				.then(() => {
					if (mine === turn) change({ checking: false });
				});
			return last;
		},
		/** The camera being checked ends, and its result is kept. */
		stop() {
			turn++;
			if (state.checking) change({ checking: false });
		},
		dispose() {
			turn++;
			clearTimeout(expiry);
		},
	};
}
