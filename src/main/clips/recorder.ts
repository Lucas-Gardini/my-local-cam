import { t } from "@shared/i18n";
import { type FileHandle, open, unlink } from "node:fs/promises";
import path from "node:path";
import { photoName } from "@shared/photoName";
import { Mp4Index } from "./mp4";

/** The disk failed, not the camera. */
class WriteError extends Error {}

export type ClipEnd = "stopped" | "limit" | "lost";
export interface ClipOptions {
	url: string;
	headers?: Record<string, string>;
	folder: string;
	camera: string;
	date?: Date;
	limit: number;
	/** Without video for this long, the camera is gone. */
	silence: number;
}
export interface Clip {
	/** Settles once video is reaching the file. */
	started: Promise<void>;
	done: Promise<{ reason: ClipEnd; seconds: number }>;
	stop(): void;
}

/** The index of an ordinary MP4 has 32-bit places. */
const MAX_BYTES = 3.5 * 1024 ** 3;

/** Never replaces a file. */
async function createFile(folder: string, camera: string, date: Date): Promise<[FileHandle, string]> {
	const name = photoName(camera, date).replace(/\.png$/, "");
	for (let copy = 1; copy <= 100; copy++) {
		const file = path.join(folder, `${name}${copy === 1 ? "" : ` (${copy})`}.mp4`);
		try {
			return [await open(file, "wx"), file];
		} catch (error) {
			const { code } = error as NodeJS.ErrnoException;
			if (code === "EEXIST") continue;
			if (code === "ENOENT" || code === "ENOTDIR")
				throw new Error(t("A pasta de fotos e vídeos não existe mais. Escolha outra em Ajustes."));
			throw new Error(t("Não foi possível gravar na pasta de fotos e vídeos."));
		}
	}
	throw new Error(t("Há vídeos demais com o mesmo nome."));
}

/** Copies the video of go2rtc to a file, as the camera sent it. */
export function recordClip({ url, headers, folder, camera, date = new Date(), limit, silence }: ClipOptions): Clip {
	const connection = new AbortController();
	let reason: ClipEnd = "lost";
	const end = (why: ClipEnd) => {
		if (connection.signal.aborted) return;
		reason = why;
		connection.abort();
	};
	let started = () => {};
	let refused = (_: unknown) => {};
	const ready = new Promise<void>((resolve, reject) => {
		started = resolve;
		refused = reject;
	});

	async function run() {
		const [file, name] = await createFile(folder, camera, date);
		const index = new Mp4Index();
		let length = 0;
		let finished = false;
		let quiet = setTimeout(end, silence, "lost");
		let full: NodeJS.Timeout | undefined;
		try {
			try {
				const response = await fetch(url, { headers, signal: connection.signal, redirect: "error" });
				if (!response.ok || !response.body) throw new Error(t("A câmera não enviou vídeo."));
				for await (const part of response.body) {
					const chunk = Buffer.from(part);
					index.feed(chunk);
					try {
						await file.write(chunk, 0, chunk.length, length);
					} catch {
						throw new WriteError(t("Não foi possível gravar: confira o espaço em disco."));
					}
					length += chunk.length;
					clearTimeout(quiet);
					quiet = setTimeout(end, silence, "lost");
					if (!full && index.samples) {
						full = setTimeout(end, limit, "limit");
						started();
					}
					if (length > MAX_BYTES) end("limit");
				}
			} catch (error) {
				// A camera that fell still leaves what it had sent.
				if (!index.samples) throw connection.signal.aborted ? new Error(t("A câmera não enviou vídeo.")) : error;
				if (error instanceof WriteError) throw error;
			}
			const { length: complete, index: moov, hide, seconds } = index.finish();
			await file.truncate(complete);
			await file.write(moov, 0, moov.length, complete);
			for (const place of hide) await file.write(Buffer.from("free"), 0, 4, place + 4);
			finished = true;
			return { reason, seconds };
		} finally {
			clearTimeout(quiet);
			clearTimeout(full);
			connection.abort();
			await file.close();
			// With video inside, even an unfinished file is worth keeping.
			if (!finished && !index.samples) await unlink(name).catch(() => {});
		}
	}
	const done = run();
	done.catch(refused);
	// Each caller waits for the half it cares about.
	ready.catch(() => {});
	return { started: ready, done, stop: () => end("stopped") };
}
