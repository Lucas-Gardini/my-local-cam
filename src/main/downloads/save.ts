import { createWriteStream } from "node:fs";
import { constants, copyFile, link, stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { t } from "@shared/i18n";

export interface Wanted {
	/** Without the extension. */
	name: string;
	size: number;
	open(signal: AbortSignal): Promise<Readable>;
}
interface Options {
	folder: string;
	files: Wanted[];
	signal: AbortSignal;
	progress(done: number, total: number): void;
}

/** Takes the final name only now, and never the one of a file that is already there. */
async function keep(partial: string, folder: string, name: string): Promise<void> {
	for (let copy = 1; copy <= 100; copy++) {
		const file = path.join(folder, `${name}${copy > 1 ? ` (${copy})` : ""}.mp4`);
		try {
			// Some drives, like the ones in exFAT, have no links.
			await link(partial, file).catch((error: NodeJS.ErrnoException) => {
				if (error.code === "EEXIST") throw error;
				return copyFile(partial, file, constants.COPYFILE_EXCL);
			});
			return;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	throw new Error(t("Há vídeos demais com o mesmo nome."));
}

/** One file after the other. A file that did not arrive whole leaves nothing behind. */
export async function saveFiles({ folder, files, signal, progress }: Options): Promise<void> {
	const total = files.reduce((sum, { size }) => sum + size, 0);
	let done = 0;
	for (const { name, size, open } of files) {
		const partial = path.join(folder, `${name}.${crypto.randomUUID().slice(0, 8)}.parte`);
		try {
			const video = await open(signal);
			video.on("data", (chunk: Buffer) => progress((done += chunk.length), total));
			await pipeline(video, createWriteStream(partial, { flags: "wx" }), { signal });
			if ((await stat(partial)).size !== size) throw new Error(t("A conexão com o servidor caiu antes do fim."));
			await keep(partial, folder, name);
		} catch (error) {
			if (signal.aborted) throw new Error(t("Cópia cancelada."));
			const { code } = error as NodeJS.ErrnoException;
			if (code === "ENOSPC") throw new Error(t("O disco deste computador está cheio."));
			if (code === "ENOENT" || code === "ENOTDIR") throw new Error(t("A pasta de fotos não existe mais. Escolha outra em Ajustes."));
			if (code) throw new Error(t("A conexão com o servidor caiu antes do fim."));
			throw error;
		} finally {
			await unlink(partial).catch(() => {});
		}
	}
}
