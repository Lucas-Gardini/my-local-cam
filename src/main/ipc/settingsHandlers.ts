import { readFile, writeFile } from "node:fs/promises";
import { dialog, ipcMain } from "electron";
import type { SettingsExportResult, SettingsImportResult } from "@shared/ipc.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { settingsExportSchema, updatePreferencesInputSchema } from "@shared/schemas";
import {
	getPreferences,
	setUnlockPassword,
	updatePreferences,
	verifyUnlockPassword,
} from "../settings/settingsService";
import { applicationStore } from "../storage/applicationStore";
import { restartBridge } from "./bridgeHandlers";

function defaultExportFilename(): string {
	const date = new Date().toISOString().slice(0, 10);
	return `mylocalcam-backup-${date}.json`;
}

export function registerSettingsHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.settingsExport, async (): Promise<SettingsExportResult> => {
		try {
			const { canceled, filePath } = await dialog.showSaveDialog({
				title: "Exportar configurações do MyLocalCam",
				defaultPath: defaultExportFilename(),
				filters: [{ name: "JSON", extensions: ["json"] }],
			});
			if (canceled || !filePath) {
				return { ok: false, message: "Exportação cancelada." };
			}

			await writeFile(filePath, JSON.stringify(applicationStore.exportRaw(), null, 2), "utf-8");
			return { ok: true, path: filePath };
		} catch (error) {
			return { ok: false, message: error instanceof Error ? error.message : String(error) };
		}
	});

	ipcMain.handle(IPC_CHANNELS.settingsImport, async (): Promise<SettingsImportResult> => {
		try {
			const { canceled, filePaths } = await dialog.showOpenDialog({
				title: "Importar configurações do MyLocalCam",
				properties: ["openFile"],
				filters: [{ name: "JSON", extensions: ["json"] }],
			});
			if (canceled || filePaths.length === 0) {
				return { ok: false, message: "Importação cancelada." };
			}

			const raw = await readFile(filePaths[0], "utf-8");

			let parsedJson: unknown;
			try {
				parsedJson = JSON.parse(raw);
			} catch {
				return { ok: false, message: "Arquivo inválido: o conteúdo não é um JSON válido." };
			}

			const parsed = settingsExportSchema.safeParse(parsedJson);
			if (!parsed.success) {
				return { ok: false, message: "Arquivo inválido: não é um backup do MyLocalCam." };
			}

			applicationStore.importRaw({
				cameras: parsed.data.cameras,
				layouts: parsed.data.layouts,
				selectedLayoutId: parsed.data.selectedLayoutId,
			});

			try {
				await restartBridge();
			} catch {
				// Bridge restart failure shouldn't hide a successful import — the
				// next reconnect/app restart will retry it.
			}

			return {
				ok: true,
				cameraCount: parsed.data.cameras.length,
				layoutCount: parsed.data.layouts.length,
			};
		} catch (error) {
			return { ok: false, message: error instanceof Error ? error.message : String(error) };
		}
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
