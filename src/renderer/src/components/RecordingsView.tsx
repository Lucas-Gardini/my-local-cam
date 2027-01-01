import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import type { PlaybackState, RecordingDay, RecordingSegment } from "@shared/recordings";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPasswordGuard, forgetRefusal } from "../lib/passwordGuard";
import { type PlayerState, toggleAudio } from "../lib/player";
import { dayOf, joined, nearest } from "../lib/recordings";
import { CameraPlayer } from "./CameraPlayer";
import { colors, RecordingControls, RecordingHeader, recordingButton as button, Timeline } from "./RecordingParts";

const names: Record<RecordingSegment["event"], string> = {
	continuous: t("Contínua"),
	motion: t("Movimento"),
	alarm: t("Alarme"),
};
const idle = () => {};

/** The video has no size for a moment while it changes from MSE to WebRTC. */
function pictureReady(video: HTMLVideoElement) {
	if (video.videoWidth) return;
	return new Promise<void>((resolve) => {
		const timer = setTimeout(done, 500);
		function done() {
			clearTimeout(timer);
			video.removeEventListener("loadeddata", done);
			resolve();
		}
		video.addEventListener("loadeddata", done);
	});
}

/** What the DVR itself recorded. The app only shows it: nothing is copied to this computer. */
export function RecordingsView({
	camera,
	baseUrl,
	place,
	onClose,
}: {
	camera: CameraViewModel;
	baseUrl: string;
	/** The choice between the server and the DVR. */
	place?: ReactNode;
	onClose: () => void;
}) {
	const [day, setDay] = useState(() => dayOf(new Date()));
	const [result, setResult] = useState<RecordingDay | "loading" | "held">("loading");
	const [stream, setStream] = useState<string | null>(null);
	const [playback, setPlayback] = useState<PlaybackState | null>(null);
	const [player, setPlayer] = useState<PlayerState["status"]>("idle");
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [audio, setAudio] = useState(false);
	const [muted, setMuted] = useState(true);
	const [still, setStill] = useState(false);
	const [error, setError] = useState("");
	// The player starts over when a callback changes.
	const onState = useCallback((state: PlayerState) => setPlayer(state.status), []);
	const canvas = useRef<HTMLCanvasElement>(null);
	const root = useRef<HTMLElement>(null);
	const { id, lowStreamName, highStreamName } = camera;
	const guard = useMemo(() => createPasswordGuard(id, `${lowStreamName} ${highStreamName}`), [id, lowStreamName, highStreamName]);

	/** Grows with every command: an answer asked for before it is out of date. */
	const latest = useRef(0);
	const load = useCallback(
		async (wanted: string) => {
			const request = ++latest.current;
			setPlayback(null);
			setStream(null);
			setStill(false);
			setError("");
			// A refused password locks the user of many DVRs after a few attempts.
			if (guard.remaining()) return setResult("held");
			setResult("loading");
			const answer = await window.myLocalCam.recordings
				.list(id, wanted)
				.catch((): RecordingDay => ({ ok: false, reason: "unknown", message: t("Não foi possível consultar o DVR.") }));
			if (request !== latest.current) return;
			if (!answer.ok && answer.reason === "authentication") guard.refused();
			setResult(answer);
		},
		[id, guard],
	);
	useEffect(() => void load(day), [day, load]);
	useEffect(() => {
		root.current?.focus();
		return () => {
			latest.current++;
			void window.myLocalCam.recordings.close().catch(() => {});
		};
	}, []);

	const segments = useMemo(() => (typeof result === "object" && result.ok ? joined(result.segments) : []), [result]);
	const started = stream !== null;
	useEffect(() => {
		if (!started) return;
		const timer = window.setInterval(() => {
			const request = latest.current;
			void window.myLocalCam.recordings
				.state()
				.then((state) => request === latest.current && setPlayback(state))
				.catch(() => {});
		}, 400);
		return () => window.clearInterval(timer);
	}, [started]);
	useEffect(() => {
		if (player === "online" && playback?.status === "playing") setStill(false);
	}, [player, playback?.status]);

	async function play(from: number) {
		const at = nearest(segments, from);
		setError(at === null ? t("Não há gravação depois desse horário neste dia.") : "");
		if (at === null) return;
		const request = ++latest.current;
		setPlayback({ status: "opening", at });
		try {
			const name = await window.myLocalCam.recordings.play(at);
			if (request !== latest.current) return;
			latest.current++;
			setStream(name);
		} catch {
			if (request !== latest.current) return;
			setError(t("Não foi possível abrir a gravação. Tente de novo."));
			setPlayback(null);
		}
	}
	/** The picture stays on screen while the connections are closed. */
	async function pause() {
		const before = latest.current;
		if (video) await pictureReady(video);
		if (before !== latest.current) return;
		const picture = canvas.current;
		if (video?.videoWidth && picture) {
			picture.width = video.videoWidth;
			picture.height = video.videoHeight;
			picture.getContext("2d")?.drawImage(video, 0, 0);
			setStill(true);
		}
		const request = ++latest.current;
		setPlayback((state) => state && { ...state, status: "paused" });
		await window.myLocalCam.recordings.pause().catch(() => {});
		if (request === latest.current) latest.current++;
	}

	const status = playback?.status;
	const running = status === "opening" || status === "playing";
	const at = playback?.at ?? null;
	const today = dayOf(new Date());
	const lost = running && player === "offline";
	const toggle = () => (running && !lost ? void pause() : at !== null && void play(status === "ended" ? 0 : at));

	let notice = "";
	if (result === "loading") notice = t("Consultando o DVR…");
	else if (result === "held") notice = t("O DVR recusou a senha há pouco. Corrija a senha da câmera antes de tentar de novo.");
	else if (!result.ok) notice = result.message;
	else if (!segments.length) notice = t("Nenhuma gravação neste dia.");
	else if (error) notice = error;
	else if (status === "failed") notice = playback?.message ?? t("A gravação parou.");
	else if (status === "ended") notice = t("Fim das gravações deste dia.");
	else if (lost) notice = t("O vídeo da gravação não abriu.");
	else if (status === "opening" || (running && player !== "online")) notice = still ? "" : t("Abrindo a gravação…");
	else if (!playback) notice = t("Clique em um horário da linha do tempo.");
	const failed = typeof result === "object" && !result.ok;

	return (
		<section
			ref={root}
			tabIndex={-1}
			aria-label={t("Gravações de {0}", camera.name)}
			className="fixed inset-0 z-[55] flex flex-col bg-zinc-950 text-zinc-100 focus:outline-none"
		>
			<RecordingHeader title={t("Gravações do DVR")} name={camera.name} day={day} today={today} onDay={setDay} onClose={onClose}>
				{place}
			</RecordingHeader>

			<div className="relative min-h-0 flex-1 bg-black">
				{stream && (
					<CameraPlayer
						key={stream}
						camera={{ ...camera, id: `gravacao-${id}`, lowStreamName: stream, highStreamName: stream }}
						baseUrl={baseUrl}
						quality="high"
						fitMode="contain"
						covered={!running}
						onState={onState}
						onMedia={setVideo}
						onAudio={setAudio}
						onMuted={setMuted}
					/>
				)}
				<canvas ref={canvas} hidden={!still} className="absolute inset-0 h-full w-full bg-black object-contain" />
				{notice && (
					<div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
						<p role="status" className="max-w-md rounded-xl bg-black/75 px-4 py-2 text-sm text-zinc-200">
							{notice}
						</p>
						{(failed || result === "held") && (
							<button
								type="button"
								className={button}
								onClick={() => {
									forgetRefusal(id);
									void load(day);
								}}
							>
								{t("Tentar de novo")}
							</button>
						)}
						{(status === "failed" || lost) && at !== null && (
							<button type="button" className={button} onClick={() => void play(at)}>
								{t("Tentar de novo")}
							</button>
						)}
					</div>
				)}
			</div>

			<footer className="space-y-3 px-5 py-4">
				<RecordingControls
					at={at}
					running={running}
					empty={!segments.length}
					muted={muted}
					audio={!!video && audio}
					onToggle={toggle}
					onGo={(time) => void play(time)}
					onMute={() => video && toggleAudio(video)}
				>
					<div className="ml-auto flex gap-3 text-xs text-zinc-400">
						{(Object.keys(names) as RecordingSegment["event"][])
							.filter((event) => segments.some((segment) => segment.event === event))
							.map((event) => (
								<span key={event} className="flex items-center gap-1.5">
									<span className={`h-2 w-2 rounded-sm ${colors[event]}`} />
									{names[event]}
								</span>
							))}
					</div>
				</RecordingControls>
				<Timeline key={day} segments={segments} at={at} onSeek={segments.length ? (time) => void play(time) : idle} />
			</footer>
		</section>
	);
}
