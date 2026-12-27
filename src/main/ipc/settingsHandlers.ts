import { readFile, writeFile, stat } from "node:fs/promises";
import { dialog } from "electron";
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

const backupFiles: BackupFiles = {
	read: async (path) => {
		if ((await stat(path)).size > 32 * 1024 * 1024) throw new Error("O arquivo de backup excede 32 MB.");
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
			message: `Substituir os dados atuais por ${cameras} câmeras e ${layouts} layouts?`,
			buttons: ["Restaurar", "Cancelar"],
			defaultId: 1,
			cancelId: 1,
		});
		assertUnlocked();
		return response === 0;
	},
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
	ipcMain.handle(
		IPC_CHANNELS.settingsExport,
		(_event, password): Promise<SettingsExportResult> =>
			exportSettingsBackup(
				applicationStore,
				backupDialogs,
				backupFiles,
				new Date(),
				passwordInput.parse(password),
			),
	);

	ipcMain.handle(IPC_CHANNELS.settingsImport, async (_event, password): Promise<SettingsImportResult> => {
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
				result.message = "Dados restaurados. Sincronização de vídeo pendente.";
			}
		}
		return result;
	});

	ipcMain.handle(IPC_CHANNELS.settingsGetPreferences, () => getPreferences());

	ipcMain.handle(IPC_CHANNELS.settingsUpdatePreferences, (_event, rawInput: unknown) => {
		const input = updatePreferencesInputSchema.parse(rawInput);
		const updated = updatePreferences(input);
		notify("preferences");
		if (input.updateCheck) checkForUpdates();
		return updated;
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
							? `Muitas senhas erradas. Tente de novo em ${formatWait(waitMs)}.`
							: "Senha atual incorreta.",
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
			void syncBridge()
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
