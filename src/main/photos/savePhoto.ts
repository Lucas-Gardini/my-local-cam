import { t } from "@shared/i18n";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { photoName } from "@shared/photoName";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Never replaces a file: two photos in the same second get different names. */
export async function savePhoto(folder: string, camera: string, png: Uint8Array, date = new Date()): Promise<void> {
	if (PNG.some((byte, index) => png[index] !== byte)) throw new Error(t("A imagem não é um PNG."));
	const name = photoName(camera, date);
	for (let copy = 1; copy <= 100; copy++) {
		const file = copy === 1 ? name : name.replace(/\.png$/, ` (${copy}).png`);
		try {
			await writeFile(path.join(folder, file), png, { flag: "wx" });
			return;
		} catch (error) {
			const { code } = error as NodeJS.ErrnoException;
			if (code === "EEXIST") continue;
			if (code === "ENOENT" || code === "ENOTDIR")
				throw new Error(t("A pasta de fotos não existe mais. Escolha outra em Ajustes."));
			throw new Error(t("Não foi possível gravar na pasta de fotos."));
		}
	}
	throw new Error(t("Há fotos demais com o mesmo nome."));
}
