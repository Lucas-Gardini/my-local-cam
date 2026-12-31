import { getLanguage, t } from "@shared/i18n";
import { readFile, writeFile, stat } from "node:fs/promises";
import { BrowserWindow, dialog, ipcMain as open } from "electron";
import { z } from "zod";
import { guarded as ipcMain, assertUnlocked, isLocked, unlock } from "./guard";
import { invalidateCameraSources } from "../cameras/cameraRepository";
import { learnDevices } from "./cameraHandlers";
import { notify } from "./windowHandlers";
const passwordInput = z.string().max(4096).optional();
import type { SettingsExportResult, SettingsImportResult } from "@shared/ipc.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { updatePreferencesInputSchema } from "@shared/schemas";
import type { UnlockResult } from "@shared/settings.types";
import { formatWait } from "@shared/waitTime";
import {
	exportSettingsBackup,
	importSettingsBackup,
	type BackupDialogs,
	type BackupFiles,
	createVersionedBackup,
	type SettingsBackupContents,
} from "../settings/settingsBackupService";
import {
	getPreferences,
	setUnlockPassword,
	updatePreferences,
	unlockAttempts,
} from "../settings/settingsService";
import { checkForUpdates } from "../updates";
import { applicationStore } from "../storage/applicationStore";
import { ensureDefaultLayout } from "./layoutHandlers";
import { syncBridge } from "./bridgeHandlers";
import { serverMode } from "../serverMode";
import { INTERNAL } from "../serverMode/places";

const backupFiles: BackupFiles = {
	read: async (path) => {
		if ((await stat(path)).size > 32 * 1024 * 1024) throw new Error(t("O arquivo de backup excede 32 MB."));
		return readFile(path, "utf-8");
	},
	write: (path, contents) => {
		assertUnlocked();
		return writeFile(path, contents, "utf-8");
	},
};

const backupDialogs: BackupDialogs = {
	async confirmRestore(cameras, layouts) {
		assertUnlocked();
		const { response } = await dialog.showMessageBox({
			type: "warning",
			message: t("Substituir os dados atuais por {0} câmeras e {1} layouts?", cameras, layouts),
			buttons: [t("Restaurar"), t("Cancelar")],
			defaultId: 1,
			cancelId: 1,
		});
		assertUnlocked();
		return response === 0;
	},
	async confirmPlaintextExport(): Promise<boolean> {
		const { response } = await dialog.showMessageBox({
			type: "warning",
			title: t("Backup contém credenciais legíveis"),
			message: t("O arquivo exportado conterá usuários, senhas e endereços das câmeras em texto legível."),
			detail:
				t("Guarde-o em um local seguro. Qualquer pessoa com acesso ao arquivo poderá ler e usar essas credenciais."),
			buttons: [t("Continuar e exportar"), t("Cancelar")],
			defaultId: 1,
			cancelId: 1,
			noLink: true,
		});
		return response === 0;
	},
	async chooseExportPath(defaultFilename: string): Promise<string | null> {
		const { canceled, filePath } = await dialog.showSaveDialog({
			title: t("Exportar configurações do MyLocalCam"),
			defaultPath: defaultFilename,
			filters: [{ name: "JSON", extensions: ["json"] }],
		});
		return canceled || !filePath ? null : filePath;
	},
	async chooseImportPath(): Promise<string | null> {
		const { canceled, filePaths } = await dialog.showOpenDialog({
			title: t("Importar configurações do MyLocalCam"),
			properties: ["openFile"],
			filters: [{ name: "JSON", extensions: ["json"] }],
		});
		return canceled || filePaths.length === 0 ? null : filePaths[0];
	},
};

/** The file is chosen in this computer, and what goes in it is of the server. */
async function exportFromServer(password?: string): Promise<SettingsExportResult> {
	try {
		const contents = await serverMode.call<SettingsBackupContents>(INTERNAL.exportData);
		const { visual } = applicationStore.exportPlaintext();
		const store = { ...applicationStore, exportPlaintext: () => ({ ...contents, visual }) };
		return await exportSettingsBackup(store, backupDialogs, backupFiles, new Date(), password);
	} catch (error) {
		return { ok: false, message: (error as Error).message };
	}
}
async function importToServer(password?: string): Promise<SettingsImportResult> {
	let chosen: SettingsBackupContents | undefined;
	const store = {
		...applicationStore,
		importPlaintext(contents: SettingsBackupContents) {
			chosen = contents;
		},
	};
	const result = await importSettingsBackup(store, backupDialogs, backupFiles, password);
	if (!result.ok || !chosen) return result;
	try {
		await serverMode.call(INTERNAL.restoreData, JSON.stringify(createVersionedBackup(chosen)));
		return result;
	} catch (error) {
		return { ok: false, message: (error as Error).message };
	}
}
/** What the page sees. The alerts are of the side in use. */
const shownPreferences = () => ({ ...getPreferences(), ...(serverMode.active() && { offlineAlerts: serverMode.alerts() ?? { cameraIds: [], minutes: 2, back: false } }) });

export function registerSettingsHandlers(): void {
	// Also while locked: the lock screen needs it.
	open.on(IPC_CHANNELS.language, (event) => {
		event.returnValue = getLanguage();
	});

	ipcMain.handle(
		IPC_CHANNELS.settingsExport,
		(_event, password): Promise<SettingsExportResult> =>
			serverMode.active() ? exportFromServer(passwordInput.parse(password)) :
			exportSettingsBackup(
				applicationStore,
				backupDialogs,
				backupFiles,
				new Date(),
				passwordInput.parse(password),
			),
	);

	ipcMain.handle(IPC_CHANNELS.settingsImport, async (_event, password): Promise<SettingsImportResult> => {
		if (serverMode.active()) return importToServer(passwordInput.parse(password));
		const result = await importSettingsBackup(
			applicationStore,
			backupDialogs,
			backupFiles,
			passwordInput.parse(password),
		);
		if (result.ok) {
			try {
				invalidateCameraSources();
				ensureDefaultLayout();
				notify("restore");
				await syncBridge();
			} catch {
				result.message = t("Dados restaurados. Sincronização de vídeo pendente.");
			}
		}
		return result;
	});

	ipcMain.handle(IPC_CHANNELS.settingsGetPreferences, () => shownPreferences());

	ipcMain.handle(IPC_CHANNELS.settingsUpdatePreferences, async (_event, rawInput: unknown) => {
		const { offlineAlerts, ...rest } = updatePreferencesInputSchema.parse(rawInput);
		const before = getLanguage();
		if (offlineAlerts && serverMode.active()) await serverMode.setAlerts(offlineAlerts);
		const input = { ...rest, ...(offlineAlerts && !serverMode.active() && { offlineAlerts }) };
		updatePreferences(input);
		notify("preferences");
		// The pages read the language only once, as they load.
		if (getLanguage() !== before) for (const window of BrowserWindow.getAllWindows()) window.webContents.reload();
		if (input.updateCheck) checkForUpdates();
		return shownPreferences();
	});

	ipcMain.handle(
		IPC_CHANNELS.settingsSetUnlockPassword,
		async (_event, rawPassword: unknown, current: unknown) => {
			const password = z.string().min(1).max(4096).nullable().parse(rawPassword);
			if (getPreferences().hasUnlockPassword) {
				const { ok, waitMs } = await unlockAttempts.verify(passwordInput.parse(current) ?? "");
				if (!ok)
					throw new Error(
						waitMs
							? t("Muitas senhas erradas. Tente de novo em {0}.", formatWait(waitMs))
							: t("Senha atual incorreta."),
					);
			}
			await setUnlockPassword(password);
			notify("preferences");
		},
	);

	ipcMain.handle(IPC_CHANNELS.settingsVerifyUnlockPassword, async (_event, password: unknown): Promise<UnlockResult> => {
		const result = await unlockAttempts.verify(z.string().max(4096).parse(password));
		if (result.ok && isLocked()) {
			unlock();
			notify("session");
			// The page opens the videos before go2rtc is up. Without this they would wait for the next attempt.
			if (serverMode.active()) serverMode.connect();
			else void syncBridge()
				.catch(() => {})
				.then(() => {
					if (isLocked()) return;
					notify("resume");
					learnDevices();
				});
		}
		return result;
	});
}
