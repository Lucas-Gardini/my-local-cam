import type { UpgradeFailure, UpgradeProgress } from "@shared/server.types";
import { isNewer, VERSION } from "@shared/versions";
import { DownloadFailure } from "../main/updates/download";

/** With what the next start needs to finish it, if the power fails. */
export type Recorded = UpgradeProgress & { previous?: string; reverting?: boolean };

/** What changes from one package to the other, and in the tests. */
export interface Machine {
	/** `whole` is false when an installation stopped in the middle, `held` when the administrator wants no updates. */
	installed(): { version: string; whole: boolean; held: boolean } | null;
	/** Resolves to a file whose origin was confirmed. Rejects with a DownloadFailure. */
	download(version: string): Promise<string>;
	/** `repair` also takes a package left in the middle, or an older one. */
	install(file: string, repair: boolean): Promise<boolean>;
	healthy(version: string): Promise<boolean>;
	record(progress: Recorded): void;
	clean(): void;
	/** Between two attempts of `recover`. */
	pause(): Promise<void>;
}

/** Of `recover`, which starts with the computer: the network and the updates of the system may take a while. */
const ATTEMPTS = 10;

function causeOf(error: unknown): UpgradeFailure {
	if (error instanceof DownloadFailure) return error.reason;
	return (error as NodeJS.ErrnoException | null)?.code === "ENOSPC" ? "space" : "offline";
}
/** A package in the middle keeps its files and how to go back, for the next start. */
function broken(version: string, previous: string | undefined, machine: Machine): Recorded {
	const progress = { state: "failed", version, reason: "broken" } as const;
	const whole = machine.installed()?.whole ?? true;
	machine.record(whole || !previous ? progress : { ...progress, previous });
	if (whole) machine.clean();
	return progress;
}

/** Runs as the administrator. `asked` is never trusted: it may come from a service taken over by someone else. */
export async function upgrade(asked: string, machine: Machine): Promise<Recorded> {
	const current = machine.installed();
	const valid = VERSION.test(asked);
	const refuse = (reason: UpgradeFailure) => {
		const progress = { state: "failed", version: valid ? asked : (current?.version ?? ""), reason } as const;
		machine.record(progress);
		return progress;
	};
	if (!current || !valid || !(isNewer(asked, current.version) || (!current.whole && asked === current.version))) return refuse("refused");
	if (current.held) return refuse("held");

	const previous = current.version;
	const end = (progress: UpgradeProgress) => {
		machine.record(progress);
		machine.clean();
		return progress;
	};
	const fail = (reason: UpgradeFailure) => end({ state: "failed", version: asked, reason });

	machine.record({ state: "downloading", version: asked });
	let file: string;
	try {
		file = await machine.download(asked);
	} catch (error) {
		return fail(causeOf(error));
	}
	machine.record({ state: "installing", version: asked, previous });
	if ((await machine.install(file, !current.whole)) && (await machine.healthy(asked))) return end({ state: "done", version: asked });

	const left = machine.installed();
	if (left?.whole && left.version === previous && (await machine.healthy(previous))) return fail("install");
	machine.record({ state: "installing", version: asked, previous, reverting: true });
	try {
		if ((await machine.install(await machine.download(previous), true)) && (await machine.healthy(previous))) return fail("reverted");
	} catch {
		// Nothing else to try now.
	}
	return broken(asked, previous, machine);
}

/** When the computer turns on. Only finishes what had already touched the package. */
export async function recover(last: Recorded | null, machine: Machine): Promise<void> {
	const end = (progress?: UpgradeProgress) => {
		if (progress) machine.record(progress);
		machine.clean();
	};
	if (!last || last.state === "done") return end();
	const { version, previous } = last;
	if (last.state === "failed" && !(last.reason === "broken" && previous)) return end();
	const interrupted = { state: "failed", version, reason: "interrupted" } as const;
	if (last.state === "downloading") return end(interrupted);

	// The version that did not work is never tried again.
	let back = !!previous && (last.state === "failed" || !!last.reverting);
	const found = machine.installed();
	if (!found || found.held || (found.whole && found.version !== version && (!back || found.version !== previous))) return end(interrupted);

	let refusals = 0;
	for (let attempt = 0; attempt <= ATTEMPTS; ) {
		const target = back && previous ? previous : version;
		const now = machine.installed();
		if (now?.whole && now.version === target) {
			if (await machine.healthy(target)) return end(back ? { state: "failed", version, reason: "reverted" } : { state: "done", version });
			if (back || !previous || previous === version) break;
			back = true;
			continue;
		}
		if (attempt === ATTEMPTS) break;
		machine.record({ state: "installing", version, ...(previous && { previous }), ...(back && { reverting: true }) });
		let installed = false;
		try {
			const file = await machine.download(target);
			installed = await machine.install(file, true);
			if (!installed) refusals++;
		} catch {
			// Without network yet, for example.
		}
		attempt++;
		if (installed) continue;
		if (!back && previous && previous !== version && refusals >= ATTEMPTS / 2) back = true;
		if (attempt < ATTEMPTS) await machine.pause();
	}
	broken(version, previous, machine);
}
