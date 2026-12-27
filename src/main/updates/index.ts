import { rm } from "node:fs/promises";
import path from "node:path";
import { app, shell } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";
import type { UpdateState } from "@shared/settings.types";
import { guarded } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { applicationStore } from "../storage/applicationStore";
import { downloadInstaller } from "./download";
import { createInstaller } from "./installer";
import { verifyProvenance } from "./provenance";
import { canReplaceItself, runInstaller } from "./selfInstall";
import { createUpdateChecker, fetchLatestVersion } from "./updateChecker";

const REPOSITORY = "Lucas-Gardini/my-local-cam";
/** Renaming the workflow file or the branch stops the installed versions from updating. */
const ORIGIN = {
	workflow: `https://github.com/${REPOSITORY}/.github/workflows/release.yml@refs/heads/master`,
	repositoryId: 1311595794,
};

const checker = createUpdateChecker({
	version: app.getVersion(),
	enabled: () => applicationStore.getSettings().updateCheck === true,
	/** The only request made without a click. It carries nothing about the user or the cameras. */
	fetchLatest: () => fetchLatestVersion(REPOSITORY),
	changed: () => notify("updates"),
});

export const checkForUpdates = () => void checker.tick();

let replaceable: boolean | undefined;
let stopApp = async () => {};
const folder = () => path.join(app.getPath("userData"), "atualizacao");
const installer = createInstaller({
	possible() {
		replaceable ??= canReplaceItself(app.getPath("exe"));
		return replaceable;
	},
	latest: checker.latest,
	download: (version, signal, progress) =>
		downloadInstaller({
			repository: REPOSITORY,
			version,
			folder: folder(),
			signal,
			progress,
			verify: (attestation, file) => verifyProvenance(attestation, file, ORIGIN),
		}),
	changed: () => notify("updates"),
	stopApp: () => stopApp(),
	run: runInstaller,
	reopen: () => app.relaunch(),
	exit: () => app.quit(),
});

function state(): UpdateState {
	const latest = checker.latest();
	return {
		version: app.getVersion(),
		latest,
		dismissed: latest !== null && applicationStore.getSettings().dismissedUpdate === latest,
		install: installer.state(),
	};
}

export function registerUpdates(stop: () => Promise<void>): void {
	stopApp = stop;
	// Left by the update that has just finished, or by one that was never installed.
	void rm(folder(), { recursive: true, force: true }).catch(() => {});
	guarded.handle(IPC_CHANNELS.updatesDownload, () => installer.download());
	guarded.handle(IPC_CHANNELS.updatesCancel, () => installer.cancel());
	guarded.handle(IPC_CHANNELS.updatesInstall, () => installer.install());
	guarded.handle(IPC_CHANNELS.updatesState, state);
	guarded.handle(IPC_CHANNELS.updatesCheck, async () => {
		await checker.check();
		return state();
	});
	guarded.handle(IPC_CHANNELS.updatesDismiss, () => {
		const latest = checker.latest();
		if (latest) applicationStore.setSettings({ ...applicationStore.getSettings(), dismissedUpdate: latest });
	});
	guarded.handle(IPC_CHANNELS.updatesOpen, async () => {
		const latest = checker.latest();
		if (latest) await shell.openExternal(`https://github.com/${REPOSITORY}/releases/tag/v${latest}`);
	});
	checkForUpdates();
	setInterval(checkForUpdates, 60_000).unref();
}
