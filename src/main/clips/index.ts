import { t, type Text } from "@shared/i18n";
import { CLIP_LIMIT_SECONDS, type ClipState } from "@shared/clips";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { cameraQualitySchema } from "@shared/schemas";
import { go2rtcBaseUrl, go2rtcService } from "../bridge/go2rtcService";
import { catalog } from "../catalog";
import { tunnelHeaders } from "../serverMode/tunnel";
import { serverMode } from "../serverMode";
import { assertUnlocked, guarded } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { applicationStore } from "../storage/applicationStore";
import { type Clip, type ClipEnd, recordClip } from "./recorder";

const SILENCE = 12_000;

let current: { cameraId: string; since: number | null; clip: Clip; owner: number } | null = null;
let last: ClipState["last"] = null;
let count = 0;

const length = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const endings: Record<ClipEnd, Text | ""> = {
	stopped: "",
	limit: " O trecho chegou ao limite de 5 minutos.",
	lost: " A câmera parou de enviar vídeo, e o trecho terminou antes.",
};

const ending = (reason: ClipEnd) => (endings[reason] ? t(endings[reason]) : "");

/** Settles after the file is complete. */
export async function stopClip(): Promise<void> {
	const clip = current?.clip;
	clip?.stop();
	await clip?.done.catch(() => {});
}

/** Only a click starts it: there is no schedule and no motion recording. */
export function registerClips(): void {
	guarded.handle(IPC_CHANNELS.clipsState, (): ClipState => ({
		current: current && {
			cameraId: current.cameraId,
			seconds: current.since === null ? 0 : (Date.now() - current.since) / 1000,
		},
		last,
	}));
	guarded.handle(IPC_CHANNELS.clipsStart, async (event, id: unknown, quality: unknown) => {
		const { photoFolder: folder } = applicationStore.getSettings();
		if (!folder) return { state: "no-folder" };
		if (current) return { state: "failed", message: t("Já há um trecho sendo gravado.") };
		const camera = catalog.cameras().find((candidate) => candidate.id === id && candidate.enabled);
		const ofServer = serverMode.active();
		if (!camera || (!ofServer && go2rtcService.getStatus().state !== "ready")) return { state: "failed", message: t("Câmera indisponível.") };
		const { lowStreamName, highStreamName, orientation } = camera;
		const query = new URLSearchParams({
			src: cameraQualitySchema.parse(quality) === "high" ? highStreamName : lowStreamName,
			...(orientation.rotation && { rotate: String(orientation.rotation) }),
		});
		const clip = recordClip({
			// The same stream already on screen: no other connection to the camera, and no other login.
			url: `${go2rtcBaseUrl()}/api/stream.mp4?${query}`,
			...(ofServer && { headers: tunnelHeaders }),
			folder,
			camera: camera.name,
			limit: CLIP_LIMIT_SECONDS * 1000,
			silence: SILENCE,
		});
		const own = { cameraId: camera.id, since: null as number | null, clip, owner: event.sender.id };
		current = own;
		// Closing, reloading or losing the page that shows the button ends the clip.
		const leave = () => clip.stop();
		event.sender.once("destroyed", leave);
		event.sender.once("render-process-gone", leave);
		event.sender.once("did-start-loading", leave);
		void clip.done
			.then(
				({ reason, seconds }) => ({ saved: true, message: t("Trecho de {0} salvo.{1}", length(seconds), ending(reason)) }),
				(error: Error) => ({ saved: false, message: error.message }),
			)
			.then((result) => {
				current = null;
				last = { id: ++count, cameraId: camera.id, ...result };
				if (!event.sender.isDestroyed()) {
					event.sender.off("destroyed", leave);
					event.sender.off("render-process-gone", leave);
					event.sender.off("did-start-loading", leave);
				}
				notify("clip");
			});
		try {
			await clip.started;
		} catch (error) {
			return { state: "failed", message: (error as Error).message };
		}
		assertUnlocked();
		own.since = Date.now();
		notify("clip");
		return { state: "recording" };
	});
	guarded.handle(IPC_CHANNELS.clipsStop, () => stopClip());
}
