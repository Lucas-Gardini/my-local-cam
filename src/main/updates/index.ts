import { app, shell } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";
import type { UpdateState } from "@shared/settings.types";
import { guarded } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { applicationStore } from "../storage/applicationStore";
import { createUpdateChecker, readLatestVersion } from "./updateChecker";

const REPOSITORY = "Lucas-Gardini/my-local-cam";

/** The only request the app makes to the internet. It carries nothing about the user or the cameras. */
async function fetchLatest(): Promise<string> {
	const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
		headers: { Accept: "application/vnd.github+json", "User-Agent": "MyLocalCam" },
		signal: AbortSignal.timeout(10_000),
	});
	if (!response.ok) throw new Error(`GitHub: ${response.status}`);
	return readLatestVersion(await response.json());
}

const checker = createUpdateChecker({
	version: app.getVersion(),
	enabled: () => applicationStore.getSettings().updateCheck === true,
	fetchLatest,
	changed: () => notify("updates"),
});

export const checkForUpdates = () => void checker.tick();

function state(): UpdateState {
	const latest = checker.latest();
	return {
		version: app.getVersion(),
		latest,
		dismissed: latest !== null && applicationStore.getSettings().dismissedUpdate === latest,
	};
}

export function registerUpdates(): void {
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
