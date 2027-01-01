import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { t } from "@shared/i18n";
import { photoName } from "@shared/photoName";
import type { DownloadState, SavedDay } from "@shared/savedRecordings";
import { z } from "zod";
import { catalog } from "../catalog";
import { publish } from "../events";
import { assertUnlocked, guarded } from "../ipc/guard";
import { serverMode } from "../serverMode";
import { applicationStore } from "../storage/applicationStore";
import { saveFiles } from "./save";

/** Often enough to follow, without redrawing at each piece. */
const NOTICE = 500;

let current: { cameraId: string; done: number; total: number; stop: AbortController; work: Promise<void> } | null = null;
let last: DownloadState["last"] = null;
let count = 0;

/** Locking, changing the side and closing end it. */
export async function stopDownload(): Promise<void> {
	current?.stop.abort();
	await current?.work;
}

/** Recordings of the server, to the folder that the user chose for photos and clips. */
export function registerDownloads(): void {
	guarded.handle(C.savedDownloadState, (): DownloadState => ({
		current: current && { cameraId: current.cameraId, done: current.done, total: current.total },
		last,
	}));
	guarded.handle(C.savedCancelDownload, () => stopDownload());
	guarded.handle(C.savedDownload, async (_event, rawId: unknown, rawDay: unknown, rawFrom: unknown, rawTo: unknown) => {
		const { photoFolder: folder } = applicationStore.getSettings();
		if (!folder) return { state: "no-folder" };
		if (current) return { state: "failed", message: t("Já há um vídeo sendo copiado.") };
		const cameraId = z.string().max(1024).parse(rawId);
		const [from, to] = z.tuple([z.number(), z.number()]).parse([rawFrom, rawTo]);
		try {
			const reach = await serverMode.call<SavedDay>(C.savedDay, cameraId, rawDay);
			// The file being recorded is only complete after this.
			if (reach.recordingFrom !== null && to > reach.recordingFrom) await serverMode.call(C.savedCut, cameraId);
			const { pieces } = await serverMode.call<SavedDay>(C.savedDay, cameraId, rawDay);
			const wanted = pieces.filter((piece) => piece.from < to && piece.to > from);
			if (!wanted.length) return { state: "failed", message: t("Não há gravação nesse período.") };
			assertUnlocked();
			if (current) return { state: "failed", message: t("Já há um vídeo sendo copiado.") };
			const name = catalog.cameras().find(({ id }) => id === cameraId)?.name ?? "";
			const stop = new AbortController();
			let told = 0;
			const own = { cameraId, done: 0, total: wanted.reduce((sum, { size }) => sum + size, 0), stop, work: Promise.resolve() };
			current = own;
			own.work = saveFiles({
				folder,
				signal: stop.signal,
				files: wanted.map((piece) => ({
					name: photoName(name, new Date(piece.from)).replace(/\.png$/, ""),
					size: piece.size,
					open: (signal) => serverMode.get(`/gravacao?${new URLSearchParams({ camera: cameraId, arquivo: piece.file })}`, signal),
				})),
				progress(done) {
					own.done = done;
					if (Date.now() - told < NOTICE) return;
					told = Date.now();
					publish("download");
				},
			})
				.then(
					() => ({ saved: true, message: wanted.length === 1 ? t("Vídeo salvo no computador.") : t("{0} vídeos salvos no computador.", wanted.length) }),
					(error: Error) => ({ saved: false, message: error.message }),
				)
				.then((result) => {
					current = null;
					last = { id: ++count, cameraId, ...result };
					publish("download");
				});
			publish("download");
			return { state: "started" };
		} catch (error) {
			return { state: "failed", message: (error as Error).message };
		}
	});
}
