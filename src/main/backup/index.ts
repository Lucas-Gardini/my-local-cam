import { t } from "@shared/i18n";
import { readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { BrowserWindow, dialog, type IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { z } from "zod";
import { assertUnlocked, guarded, isLocked } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { seal } from "../settings/portable";
import { createVersionedBackup } from "../settings/settingsBackupService";
import { applicationStore } from "../storage/applicationStore";
import { safeStorageCipher } from "../storage/encryptionService";
import { createAutoBackup } from "./autoBackup";

const CHECK_EVERY = 5 * 60_000;

export function registerAutoBackup(): void {
	const backup = createAutoBackup({
		read: () => applicationStore.getSettings().autoBackup,
		write(autoBackup) {
			const { autoBackup: _previous, ...settings } = applicationStore.getSettings();
			applicationStore.setSettings(autoBackup ? { ...settings, autoBackup } : settings);
		},
		vault: safeStorageCipher,
		contents() {
			const { exportedAt: _time, ...contents } = applicationStore.exportPlaintext();
			return JSON.stringify(createVersionedBackup(contents));
		},
		seal: async (contents, password) =>
			JSON.stringify(await seal(JSON.stringify({ ...JSON.parse(contents), exportedAt: new Date().toISOString() }), password)),
		files: {
			exists: (folder) =>
				stat(folder).then(
					(entry) => entry.isDirectory(),
					() => false,
				),
			async write(file, text) {
				const partial = `${file}.parcial`;
				try {
					await writeFile(partial, text, { flag: "wx" });
					await rename(partial, file);
				} catch (error) {
					await rm(partial, { force: true }).catch(() => {});
					throw error;
				}
			},
			list: (folder) => readdir(folder),
			remove: (file) => rm(file, { force: true }),
		},
		isLocked,
		changed: () => {
			if (!isLocked()) notify("backup");
		},
	});

	/** The path comes only from the window of the system, never from the page. */
	async function askFolder(event: IpcMainInvokeEvent) {
		const window = BrowserWindow.fromWebContents(event.sender);
		if (!window) return null;
		const { filePaths } = await dialog.showOpenDialog(window, {
			title: t("Pasta do backup automático"),
			defaultPath: backup.state().folder ?? undefined,
			properties: ["openDirectory", "createDirectory"],
		});
		assertUnlocked();
		return filePaths[0] ?? null;
	}
	guarded.handle(IPC_CHANNELS.autoBackupState, () => backup.state());
	guarded.handle(IPC_CHANNELS.autoBackupEnable, async (event, raw: unknown) => {
		const password = z.string().min(10).max(4096).parse(raw);
		const folder = await askFolder(event);
		if (folder) await backup.enable(folder, password);
		return backup.state();
	});
	guarded.handle(IPC_CHANNELS.autoBackupChooseFolder, async (event) => {
		const folder = await askFolder(event);
		if (folder) await backup.moveTo(folder);
		return backup.state();
	});
	guarded.handle(IPC_CHANNELS.autoBackupRun, async () => {
		await backup.runNow();
		return backup.state();
	});
	guarded.handle(IPC_CHANNELS.autoBackupDisable, () => {
		backup.disable();
		return backup.state();
	});
	const check = () => void backup.tick().catch(() => {});
	setTimeout(check, 30_000).unref();
	setInterval(check, CHECK_EVERY).unref();
}
