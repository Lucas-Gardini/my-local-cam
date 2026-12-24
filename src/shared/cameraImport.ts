import type { ImportedCamera } from "./camera.types";
import { importedCameraListSchema } from "./schemas";

export const MAX_IMPORT_BYTES = 1024 * 1024;

export function checkImportFile(size: number): void {
	if (!size) throw new Error("O arquivo está vazio.");
	if (size > MAX_IMPORT_BYTES) throw new Error("O arquivo é grande demais. O limite é 1 MB.");
}

function isBackup(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const { format, cameras, layouts } = value as Record<string, unknown>;
	return (
		(typeof format === "string" && format.startsWith("mylocalcam-")) ||
		(Array.isArray(cameras) && Array.isArray(layouts))
	);
}

/** Same rules for pasted text and files. Messages never quote the content, which holds passwords. */
export function parseCameraImport(json: string): ImportedCamera[] {
	const text = json.trim();
	if (!text) throw new Error("O conteúdo está vazio.");
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new Error("JSON inválido: verifique a sintaxe.");
	}
	if (isBackup(value))
		throw new Error(
			"Este é um backup do MyLocalCam. Use Configurações → Backup e restauração para restaurá-lo.",
		);
	if (!Array.isArray(value))
		throw new Error("Formato inesperado: o JSON precisa ser uma lista de câmeras.");
	if (!value.length) throw new Error("A lista não tem nenhuma câmera.");
	const result = importedCameraListSchema.safeParse(value);
	if (result.success) return result.data;
	const [index, field] = result.error.issues[0].path;
	throw new Error(
		`Formato inesperado na câmera ${Number(index) + 1}${
			field === undefined ? "." : `: verifique o campo “${String(field)}”.`
		}`,
	);
}

/** Keeps only the cameras that failed, so trying again doesn't duplicate the others. */
export function failedOnly(json: string, errors: { index: number }[]): string {
	const failed = new Set(errors.map((error) => error.index));
	return JSON.stringify(
		parseCameraImport(json).filter((_, index) => failed.has(index)),
		null,
		2,
	);
}
