import { t } from "@shared/i18n";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { DAY, type PlaybackState, type RecordingDay } from "@shared/recordings";
import { z } from "zod";
import { go2rtcService } from "../bridge/go2rtcService";
import { recordingSource } from "../cameras/cameraRepository";
import { type Caller, commands } from "../commands";
import { assertUnlocked } from "../ipc/lock";
import { DvrError, listFiles } from "./dvr";
import { Playback } from "./playback";
import { type Relay, startRelay } from "./relay";
import { parseTime } from "./time";

const daySchema = z.string().regex(/^20\d\d-\d\d-\d\d$/);
const timeSchema = z.number().min(0).max(DAY);

interface Session {
	midnight: number;
	playback: Playback;
	/** Stops waiting for the page to go away. */
	forget(): void;
	/** Opened with the first `play`. */
	video?: Promise<{ relay: Relay; name: string; bridge: number | undefined }>;
}
let session: Session | null = null;
/** A newer request makes the answers of the older ones worthless. */
let generation = 0;

/** Ends the playback and the connection to the DVR. */
export async function closeRecordings(): Promise<void> {
	generation++;
	const closing = session;
	session = null;
	if (!closing) return;
	closing.forget();
	closing.playback.close();
	const video = await closing.video?.catch(() => null);
	video?.relay.close();
	if (video) await go2rtcService.closeExtra(video.name);
}

async function openVideo(playback: Playback) {
	const relay = await startRelay(playback);
	try {
		return { relay, name: await go2rtcService.openExtra(relay.source), bridge: go2rtcService.getPid() };
	} catch (error) {
		relay.close();
		throw error;
	}
}

export function registerRecordings(): void {
	commands.handle(IPC_CHANNELS.recordingsList, async (caller: Caller, id: unknown, rawDay: unknown): Promise<RecordingDay> => {
		const midnight = parseTime(`${daySchema.parse(rawDay)} 00:00:00`);
		await closeRecordings();
		const current = generation;
		try {
			const { target, channel } = recordingSource(z.string().parse(id));
			const end = midnight + DAY;
			const files = (await listFiles(target, channel, midnight, end - 1)).map((file) => ({ ...file, to: Math.min(file.to, end) }));
			assertUnlocked();
			if (current !== generation || caller.gone()) throw new Error(t("Operação cancelada."));
			const forget = caller.onGone(() => void closeRecordings());
			session = { midnight, playback: new Playback(target, files), forget };
			return {
				ok: true,
				segments: files.map(({ from, to, event }) => ({
					from: Math.max(0, from - midnight),
					to: to - midnight,
					event,
				})),
			};
		} catch (error) {
			return {
				ok: false,
				reason: error instanceof DvrError ? error.reason : "unknown",
				message: error instanceof Error ? error.message : t("Não foi possível consultar o DVR."),
			};
		}
	});
	commands.handle(IPC_CHANNELS.recordingsPlay, async (_caller, at: unknown) => {
		const playing = session;
		if (!playing) throw new Error(t("Escolha o dia de novo."));
		playing.playback.play(playing.midnight + timeSchema.parse(at));
		const opened = await playing.video?.catch(() => null);
		// go2rtc started again and forgot the stream.
		if (opened && opened.bridge !== go2rtcService.getPid()) {
			opened.relay.close();
			playing.video = undefined;
		}
		playing.video ??= openVideo(playing.playback);
		try {
			return (await playing.video).name;
		} catch {
			playing.video = undefined;
			throw new Error(t("O serviço de vídeo não está disponível."));
		}
	});
	commands.handle(IPC_CHANNELS.recordingsPause, () => session?.playback.pause());
	commands.handle(IPC_CHANNELS.recordingsState, (): PlaybackState | null => {
		if (!session) return null;
		const state = session.playback.state();
		return { ...state, at: Math.min(DAY, Math.max(0, state.at - session.midnight)) };
	});
	commands.handle(IPC_CHANNELS.recordingsClose, () => closeRecordings());
}
