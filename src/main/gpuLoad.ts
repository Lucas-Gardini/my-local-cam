/** Below this the readings are noise: a program opening, a loading screen, a video. */
const BUSY = { percent: 40, ms: 10_000 };
/** Lower and longer than BUSY, so loading screens and Alt+Tab don't keep reconnecting the cameras. */
const QUIET = { percent: 20, ms: 60_000 };

/** Decides, from successive readings, whether another program is using the GPU heavily. */
export function createLoadDetector(): (load: number | null, now: number) => boolean {
	let busy = false;
	let since: number | null = null;
	return (load, now) => {
		if (load === null) return busy;
		const crossing = busy ? load < QUIET.percent : load >= BUSY.percent;
		if (!crossing) since = null;
		else if (since === null) since = now;
		else if (now - since >= (busy ? QUIET : BUSY).ms) {
			busy = !busy;
			since = null;
		}
		return busy;
	};
}

export type EngineUse = { name: string; value: number };

/** Windows reports one item per process and engine, named `pid_<id>_…`. */
export function heaviestProgram(items: EngineUse[], own: Set<number>): number {
	const programs = new Map<number, number>();
	for (const { name, value } of items) {
		const pid = Number(/^pid_(\d+)_/.exec(name)?.[1]);
		if (pid && !own.has(pid)) programs.set(pid, (programs.get(pid) ?? 0) + value);
	}
	return Math.max(0, ...programs.values());
}
