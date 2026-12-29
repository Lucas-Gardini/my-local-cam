import { t } from "@shared/i18n";
import type { InstallState } from "@shared/settings.types";
import { type Downloaded, hashFile } from "./download";

interface Dependencies {
	/** False where the app cannot replace itself: Linux, a shared installation or an unpacked copy. */
	possible(): boolean;
	latest(): string | null;
	download(version: string, signal: AbortSignal, progress: (part: number) => void): Promise<Downloaded>;
	changed(): void;
	/** Ends the videos and go2rtc, whose files are about to be replaced. */
	stopApp(): Promise<void>;
	/** Rejects if the installer did not start. */
	run(file: string): Promise<void>;
	reopen(): void;
	exit(): void;
}

/** Two clicks: one downloads, the other closes the app and installs. Nothing happens by itself. */
export function createInstaller({ possible, latest, download, changed, stopApp, run, reopen, exit }: Dependencies) {
	let state: InstallState = { state: "idle" };
	let ready: Downloaded | null = null;
	let active: { stop: AbortController; done: Promise<void> } | null = null;

	function publish(next: InstallState) {
		state = next;
		changed();
	}
	async function bring(version: string, stop: AbortController) {
		let shown = 0;
		publish({ state: "downloading", progress: 0 });
		try {
			ready = await download(version, stop.signal, (progress) => {
				if (stop.signal.aborted || (progress - shown < 0.01 && progress < 1)) return;
				shown = progress;
				publish({ state: "downloading", progress });
			});
			publish({ state: "ready" });
		} catch (error) {
			publish(stop.signal.aborted ? { state: "idle" } : { state: "failed", message: (error as Error).message });
		} finally {
			active = null;
		}
	}

	return {
		state: (): InstallState => (possible() ? state : { state: "unavailable" }),
		download(): Promise<void> {
			const version = latest();
			if (active) return active.done;
			if (!version || !possible() || state.state === "ready") return Promise.resolve();
			const stop = new AbortController();
			const own = { stop, done: Promise.resolve() };
			active = own;
			own.done = bring(version, stop);
			return own.done;
		},
		cancel() {
			active?.stop.abort();
		},
		async install(): Promise<void> {
			const installer = ready;
			if (state.state !== "ready" || !installer) throw new Error(t("Baixe a versão nova primeiro."));
			ready = null;
			// Time has passed since the download: check the file that is really going to run.
			if ((await hashFile(installer.file).catch(() => "")) !== installer.sha256) {
				publish({ state: "failed", message: t("O instalador baixado mudou e não foi aberto. Baixe de novo.") });
				throw new Error("O instalador baixado mudou.");
			}
			await stopApp();
			await run(installer.file).catch(reopen);
			exit();
		},
	};
}
