import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import { DAY, type PlaybackState, type RecordingDay, type RecordingSegment } from "@shared/recordings";
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPasswordGuard, forgetRefusal } from "../lib/passwordGuard";
import { type PlayerState, toggleAudio } from "../lib/player";
import { clock, dayOf, joined, moveDay, nearest, readClock } from "../lib/recordings";
import { CameraPlayer } from "./CameraPlayer";

const STEPS = [-60, -10, 10, 60];
const colors: Record<RecordingSegment["event"], string> = {
	continuous: "bg-zinc-500",
	motion: "bg-amber-400",
	alarm: "bg-red-400",
};
const names: Record<RecordingSegment["event"], string> = {
	continuous: t("Contínua"),
	motion: t("Movimento"),
	alarm: t("Alarme"),
};
const button =
	"rounded-full border border-zinc-700 px-3 py-1.5 text-xs text-zinc-100 transition-colors hover:border-zinc-400 disabled:opacity-35";
const field =
	"rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 [color-scheme:dark] focus:border-zinc-400 focus:outline-none";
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

function Timeline({ segments, at, onSeek }: { segments: RecordingSegment[]; at: number | null; onSeek(at: number): void }) {
	return (
		<div>
			<div
				role="slider"
				tabIndex={0}
				aria-label={t("Horário")}
				aria-valuemin={0}
				aria-valuemax={DAY}
				aria-valuenow={Math.round(at ?? 0)}
				aria-valuetext={at === null ? t("Nenhum horário") : clock(at)}
				className="relative h-9 cursor-pointer overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
				onClick={(event) => {
					const { left, width } = event.currentTarget.getBoundingClientRect();
					onSeek(((event.clientX - left) / width) * DAY);
				}}
				onKeyDown={(event) => {
					const step = { ArrowLeft: -10, ArrowRight: 10, PageDown: -600, PageUp: 600 }[event.key];
					if (!step) return;
					event.preventDefault();
					onSeek((at ?? 0) + step);
				}}
			>
				{segments.map(({ from, to, event }) => (
					<span
						key={`${event}${from}`}
						data-segment={event}
						className={`absolute inset-y-1.5 min-w-px ${colors[event]}`}
						style={{ left: `${(from / DAY) * 100}%`, width: `${((to - from) / DAY) * 100}%` }}
					/>
				))}
				{at !== null && (
					<span className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_black]" style={{ left: `${(at / DAY) * 100}%` }} />
				)}
			</div>
			<div aria-hidden className="mt-1 flex justify-between font-mono text-xs text-zinc-400">
				{Array.from({ length: 13 }, (_, index) => (
					<span key={index * 2}>{String(index * 2).padStart(2, "0")}h</span>
				))}
			</div>
		</div>
	);
}

/** What the DVR itself recorded. The app only shows it: nothing is copied to this computer. */
export function RecordingsView({ camera, baseUrl, onClose }: { camera: CameraViewModel; baseUrl: string; onClose: () => void }) {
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
			<header className="flex items-center justify-between gap-4 px-5 py-3">
				<div className="min-w-0">
					<p className="eyebrow">{t("Gravações do DVR")}</p>
					<h2 className="truncate text-sm font-semibold">{camera.name}</h2>
				</div>
				<div className="flex items-center gap-1.5">
					<button type="button" title={t("Dia anterior")} className={button} onClick={() => setDay(moveDay(day, -1))}>
						<ChevronLeft size={14} />
					</button>
					<input
						type="date"
						id="recording-day"
						aria-label={t("Dia")}
						className={field}
						value={day}
						max={today}
						onChange={({ target }) => /^20\d\d-\d\d-\d\d$/.test(target.value) && setDay(target.value)}
					/>
					<button type="button" title={t("Próximo dia")} className={button} disabled={day >= today} onClick={() => setDay(moveDay(day, 1))}>
						<ChevronRight size={14} />
					</button>
					<button type="button" title={t("Voltar ao vivo")} className={`${button} ml-3 flex items-center gap-1.5`} onClick={onClose}>
						<X size={14} />
						{t("Ao vivo")}
					</button>
				</div>
			</header>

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
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						title={running ? t("Pausar") : t("Continuar")}
						disabled={at === null}
						onClick={toggle}
						className="rounded-full bg-white p-2 text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-35"
					>
						{running ? <Pause size={15} /> : <Play size={15} />}
					</button>
					{STEPS.map((step) => (
						<button key={step} type="button" className={button} disabled={at === null} onClick={() => at !== null && void play(at + step)}>
							{step > 0 ? "+" : "−"}
							{Math.abs(step) === 60 ? "1 min" : "10 s"}
						</button>
					))}
					<span className="min-w-20 px-2 text-center font-mono text-sm tabular-nums" data-recording-at>
						{at === null ? "--:--:--" : clock(at)}
					</span>
					<form
						className="flex items-center gap-1.5"
						onSubmit={(event) => {
							event.preventDefault();
							const wanted = readClock(String(new FormData(event.currentTarget).get("hora")));
							if (wanted !== null) void play(wanted);
						}}
					>
						<input type="time" name="hora" id="recording-time" step={1} aria-label={t("Ir para o horário")} className={field} />
						<button type="submit" className={button} disabled={!segments.length}>
							{t("Ir")}
						</button>
					</form>
					<button
						type="button"
						title={muted ? t("Ativar áudio") : t("Silenciar")}
						className={button}
						disabled={!video || !audio}
						onClick={() => video && toggleAudio(video)}
					>
						{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
					</button>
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
				</div>
				<Timeline segments={segments} at={at} onSeek={segments.length ? (time) => void play(time) : idle} />
			</footer>
		</section>
	);
}
