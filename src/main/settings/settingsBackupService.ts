import { t } from "@shared/i18n";
import { isAllowedBackupSource } from "../cameras/destinations";
import { seal, open } from "./portable";
import { validateReferences } from "../storage/references";
import type { VisualPreferences } from "@shared/settings.types";
import type { Camera } from "@shared/camera.types";
import type { SettingsExportResult, SettingsImportResult } from "@shared/ipc.types";
import type { CameraLayout } from "@shared/layout.types";
import {
	equivalentSettingsBackupSchema,
	legacySettingsBackupSchema,
	settingsBackupSchema,
} from "@shared/schemas";
import type { LegacyStoredCamera } from "../storage/connectionStorage";

export interface SettingsBackupContents {
	visual?: VisualPreferences;
	cameras: Camera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	exportedAt?: string;
}

export interface VersionedSettingsBackup extends SettingsBackupContents {
	format: "mylocalcam-backup";
	version: 1;
}

export interface BackupStore {
	exportPlaintext(): SettingsBackupContents;
	importPlaintext(data: SettingsBackupContents): void;
	decryptLegacyBackup(cameras: LegacyStoredCamera[]): Camera[];
}

export interface BackupDialogs {
	confirmRestore(cameras: number, layouts: number): Promise<boolean>;
	confirmPlaintextExport(): Promise<boolean>;
	chooseExportPath(defaultFilename: string): Promise<string | null>;
	chooseImportPath(): Promise<string | null>;
}

export interface BackupFiles {
	read(path: string): Promise<string>;
	write(path: string, contents: string): Promise<void>;
}

function defaultExportFilename(now: Date): string {
	return `mylocalcam-backup-${now.toISOString().slice(0, 10)}.json`;
}

export function createVersionedBackup(contents: SettingsBackupContents): VersionedSettingsBackup {
	return {
		...contents,
		format: "mylocalcam-backup",
		version: 1,
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSettingsBackup(
	value: unknown,
	decryptLegacy: (cameras: LegacyStoredCamera[]) => Camera[],
): SettingsBackupContents {
	if (isRecord(value) && ("format" in value || "version" in value)) {
		const parsed = settingsBackupSchema.safeParse(value);
		if (!parsed.success) {
			throw new Error(t("Arquivo inválido: versão de backup não suportada ou conteúdo incompatível."));
		}
		return parsed.data;
	}

	const plaintext = equivalentSettingsBackupSchema.safeParse(value);
	if (plaintext.success) {
		return plaintext.data;
	}

	const legacy = legacySettingsBackupSchema.safeParse(value);
	if (legacy.success) {
		let cameras: Camera[];
		try {
			cameras = decryptLegacy(legacy.data.cameras);
		} catch {
			throw new Error(
				t("Não foi possível descriptografar este backup legado. Importe-o na mesma conta do Windows em que foi exportado."),
			);
		}
		return {
			cameras,
			layouts: legacy.data.layouts,
			selectedLayoutId: legacy.data.selectedLayoutId,
			exportedAt: legacy.data.exportedAt,
		};
	}

	throw new Error(t("Arquivo inválido: não é um backup compatível do MyLocalCam."));
}

export async function exportSettingsBackup(
	store: BackupStore,
	dialogs: BackupDialogs,
	files: BackupFiles,
	now = new Date(),
	password = "",
): Promise<SettingsExportResult> {
	try {
		if (!password && !(await dialogs.confirmPlaintextExport())) {
			return { ok: false, message: t("Exportação cancelada.") };
		}

		const path = await dialogs.chooseExportPath(defaultExportFilename(now));
		if (!path) {
			return { ok: false, message: t("Exportação cancelada.") };
		}

		const backup = createVersionedBackup(store.exportPlaintext());
		const body = JSON.stringify(backup, null, 2);
		await files.write(path, password ? JSON.stringify(await seal(body, password)) : body);
		return { ok: true, path };
	} catch (error) {
		return { ok: false, message: error instanceof Error ? error.message : String(error) };
	}
}

export async function importSettingsBackup(
	store: BackupStore,
	dialogs: BackupDialogs,
	files: BackupFiles,
	password = "",
): Promise<SettingsImportResult> {
	try {
		const path = await dialogs.chooseImportPath();
		if (!path) {
			return { ok: false, message: t("Importação cancelada.") };
		}

		const raw = await files.read(path);
		let value: unknown;
		try {
			value = JSON.parse(raw);
		} catch {
			return { ok: false, message: t("Arquivo inválido: o conteúdo não é um JSON válido.") };
		}

		if (isRecord(value) && value.format === "mylocalcam-protected")
			value = JSON.parse(await open(value, password));
		const parsed = parseSettingsBackup(value, (cameras) => store.decryptLegacyBackup(cameras));
		for (const camera of parsed.cameras) {
			for (const source of [camera.lowQualitySource, camera.highQualitySource]) {
				if (source === null) continue;
				if (!isAllowedBackupSource(camera.sourceType, source))
					throw new Error(t("Fonte de vídeo incompatível no backup."));
			}
		}
		validateReferences(parsed.cameras, parsed.layouts, parsed.selectedLayoutId);
		if (!(await dialogs.confirmRestore(parsed.cameras.length, parsed.layouts.length)))
			return { ok: false, message: t("Importação cancelada.") };
		store.importPlaintext(parsed);
		return {
			ok: true,
			cameraCount: parsed.cameras.length,
			layoutCount: parsed.layouts.length,
		};
	} catch (error) {
		return { ok: false, message: error instanceof Error ? error.message : String(error) };
	}
}
