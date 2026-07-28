import { readFile, writeFile } from "node:fs/promises";
import { dialog, ipcMain } from "electron";
import type { SettingsExportResult, SettingsImportResult } from "@shared/ipc.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { updatePreferencesInputSchema } from "@shared/schemas";
import {
	exportSettingsBackup,
	importSettingsBackup,
	type BackupDialogs,
	type BackupFiles,
} from "../settings/settingsBackupService";
import {
	getPreferences,
	setUnlockPassword,
	updatePreferences,
	verifyUnlockPassword,
} from "../settings/settingsService";
import { applicationStore } from "../storage/applicationStore";
import { restartBridge } from "./bridgeHandlers";

const backupFiles: BackupFiles = {
	read: (path) => readFile(path, "utf-8"),
	write: (path, contents) => writeFile(path, contents, "utf-8"),
};

const backupDialogs: BackupDialogs = {
	async confirmPlaintextExport(): Promise<boolean> {
		const { response } = await dialog.showMessageBox({
			type: "warning",
			title: "Backup contém credenciais legíveis",
			message: "O arquivo exportado conterá usuários, senhas e endereços das câmeras em texto legível.",
			detail:
				"Guarde-o em um local seguro. Qualquer pessoa com acesso ao arquivo poderá ler e usar essas credenciais.",
			buttons: ["Continuar e exportar", "Cancelar"],
			defaultId: 1,
			cancelId: 1,
			noLink: true,
		});
		return response === 0;
	},
	async chooseExportPath(defaultFilename: string): Promise<string | null> {
		const { canceled, filePath } = await dialog.showSaveDialog({
			title: "Exportar configurações do MyLocalCam",
			defaultPath: defaultFilename,
			filters: [{ name: "JSON", extensions: ["json"] }],
		});
		return canceled || !filePath ? null : filePath;
	},
	async chooseImportPath(): Promise<string | null> {
		const { canceled, filePaths } = await dialog.showOpenDialog({
			title: "Importar configurações do MyLocalCam",
			properties: ["openFile"],
			filters: [{ name: "JSON", extensions: ["json"] }],
		});
		return canceled || filePaths.length === 0 ? null : filePaths[0];
	},
};

export function registerSettingsHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.settingsExport, (): Promise<SettingsExportResult> =>
		exportSettingsBackup(applicationStore, backupDialogs, backupFiles),
	);

	ipcMain.handle(IPC_CHANNELS.settingsImport, async (): Promise<SettingsImportResult> => {
		const result = await importSettingsBackup(applicationStore, backupDialogs, backupFiles);
		if (result.ok) {
			try {
				await restartBridge();
			} catch {
				// The fully validated import is already durable. A later reconnect
				// or app restart can retry the media bridge.
			}
		}
		return result;
	});

	ipcMain.handle(IPC_CHANNELS.settingsGetPreferences, () => getPreferences());

	ipcMain.handle(IPC_CHANNELS.settingsUpdatePreferences, (_event, rawInput: unknown) => {
		const input = updatePreferencesInputSchema.parse(rawInput);
		return updatePreferences(input);
	});

	ipcMain.handle(IPC_CHANNELS.settingsSetUnlockPassword, (_event, password: string | null) => {
		setUnlockPassword(password);
	});

	ipcMain.handle(IPC_CHANNELS.settingsVerifyUnlockPassword, (_event, password: string): boolean =>
		verifyUnlockPassword(password),
	);
}
