import type { CameraViewModel } from "@shared/camera.types";
import { t } from "@shared/i18n";
import { isTurned, videoTransform } from "@shared/orientation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { startDownload, useDownload } from "../lib/downloads";
import { errorText } from "../lib/errorText";
import { clock, dayOf } from "../lib/recordings";
import { createReplay, type Replay, type ReplayState } from "../lib/saved-player";
import { clipped, savedSegments } from "../lib/savedPieces";
import { colors, RecordingControls, RecordingHeader, recordingButton as button, Timeline } from "./RecordingParts";

const REFRESH = 20_000;
const JUST_NOW = 120_000;
const NOTHING: ReplayState = { day: null, received: 0, player: null, busy: false, problem: null, failure: null };

/** What the recording server kept of this camera. */
export function ServerRecordings({
	camera: { id, name, orientation },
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
	const [{ day: kept, player, busy, problem, failure }, setState] = useState<ReplayState>(NOTHING);
	const [error, setError] = useState("");
	const [mark, setMark] = useState<{ from: number | null; to: number | null }>({ from: null, to: null });
	const download = useDownload();
	const root = useRef<HTMLElement>(null);
	const first = useRef<HTMLVideoElement>(null);
	const second = useRef<HTMLVideoElement>(null);
	const replay = useRef<Replay>();

	useEffect(() => {
		root.current?.focus();
		if (!first.current || !second.current) return;
		const { saved, session } = window.myLocalCam;
		const current = createReplay({
			videos: [first.current, second.current],
			address: ({ file }) => `${baseUrl}/gravacao?${new URLSearchParams({ camera: id, arquivo: file })}`,
			read: (wanted) => saved.day(id, wanted),
			cut: () => saved.cut(id),
			onChange: (next) => setState({ ...next }),
		});
		replay.current = current;
		const timer = window.setInterval(() => void current.refresh(), REFRESH);
		// Another computer may protect a period.
		const off = session.onChange((kind) => {
			if (kind === "saved") void current.refresh();
		});
		return () => {
			window.clearInterval(timer);
			off();
			current.dispose();
			replay.current = undefined;
		};
	}, [id, baseUrl]);
	useEffect(() => {
		setMark({ from: null, to: null });
		setError("");
		void replay.current?.load(day);
	}, [day]);

	const today = kept?.today ?? dayOf(new Date());
	// The clock of the server only matters when a new answer arrives.
	const segments = useMemo(() => (kept ? savedSegments(kept, replay.current?.now() ?? kept.now) : []), [kept]);
	const start = kept?.start ?? 0;
	const status = player?.status;
	const running = status === "opening" || status === "playing";
	const at = player ? (player.at - start) / 1000 : null;
	const play = (moment: number) => {
		setError("");
		void replay.current?.play(Math.max(start, Math.round(moment)));
	};
	const go = (seconds: number) => play(start + seconds * 1000);

	function change(edge: "from" | "to") {
		if (at === null) return;
		setError("");
		setMark((current) => {
			const next = { ...current, [edge]: at };
			// A period that ends before it begins was meant to be another one.
			if (next.from !== null && next.to !== null && next.to <= next.from) next[edge === "from" ? "to" : "from"] = null;
			return next;
		});
	}
	const marked = mark.from !== null && mark.to !== null ? { from: mark.from, to: mark.to } : null;
	async function attempt(work: () => Promise<void>) {
		setError("");
		try {
			await work();
		} catch (reason) {
			setError(errorText(reason));
		}
	}
	const period = marked && [start + Math.floor(marked.from * 1000), start + Math.ceil(marked.to * 1000)] as const;
	const protections = kept ? kept.protections.map((protection) => ({ id: protection.id, ...clipped(kept, protection) })) : [];

	let notice = "";
	if (failure) notice = errorText(failure);
	else if (!kept) notice = t("Consultando o servidor…");
	else if (busy) notice = t("Buscando o que acabou de ser gravado…");
	else if (!segments.length) notice = t("Nenhuma gravação neste dia.");
	else if (player?.reason === "format") notice = t("Este computador não mostra vídeo em H.265. Salve o trecho e abra em outro programa.");
	else if (status === "failed") notice = t("O vídeo da gravação não abriu.");
	else if (status === "ended") notice = kept.recordingFrom !== null ? t("Você chegou ao momento atual.") : t("Fim das gravações deste dia.");
	else if (status === "opening") notice = t("Abrindo a gravação…");
	else if (!player) notice = t("Clique em um horário da linha do tempo.");
	const refused =
		problem === "recording"
			? t("Esse momento ainda está sendo gravado. Tente de novo em alguns segundos.")
			: problem === "nothing"
				? t("Não há gravação depois desse horário neste dia.")
				: problem && errorText(problem);
	const transform = videoTransform(orientation);
	const [width, height] = isTurned(orientation) ? ["100cqh", "100cqw"] : ["100%", "100%"];

	return (
		<section
			ref={root}
			tabIndex={-1}
			aria-label={t("Gravações de {0}", name)}
			className="fixed inset-0 z-[55] flex flex-col bg-zinc-950 text-zinc-100 focus:outline-none"
		>
			<RecordingHeader
				title={t("Gravações do servidor")}
				name={name}
				day={day}
				today={today}
				oldest={kept?.oldest}
				onDay={setDay}
				onClose={onClose}
			>
				{place}
			</RecordingHeader>

			<div className="relative min-h-0 flex-1 overflow-hidden bg-black [container-type:size]">
				<div
					className="absolute left-1/2 top-1/2"
					style={{ width, height, transform: `translate(-50%, -50%) ${transform}` }}
				>
					{[first, second].map((ref, index) => (
						<video
							key={index === 0 ? "first" : "second"}
							ref={ref}
							muted
							playsInline
							style={{ visibility: "hidden" }}
							className="absolute inset-0 h-full w-full object-contain"
						/>
					))}
				</div>
				{notice && (
					<div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
						<p role="status" className="max-w-md rounded-xl bg-black/75 px-4 py-2 text-sm text-zinc-200">
							{notice}
						</p>
						{failure && (
							<button type="button" className={button} onClick={() => void replay.current?.load(day)}>
								{t("Tentar de novo")}
							</button>
						)}
						{player?.reason === "lost" && !busy && (
							<button type="button" className={button} onClick={() => replay.current?.toggle()}>
								{t("Tentar de novo")}
							</button>
						)}
					</div>
				)}
			</div>

			<footer className="space-y-3 px-5 py-4">
				{(error || refused) && (
					<p role="alert" className="text-xs text-red-400">
						{error || refused}
					</p>
				)}
				<RecordingControls
					at={at}
					running={running}
					empty={!segments.length}
					muted={player?.muted ?? true}
					audio={!!player?.audio}
					onToggle={() => replay.current?.toggle()}
					onGo={go}
					onMute={() => replay.current?.mute(!player?.muted)}
				>
					{kept?.recordingFrom != null && day === today && (
						<button type="button" className={button} onClick={() => play((replay.current?.now() ?? kept.now) - JUST_NOW)}>
							{t("Há 2 minutos")}
						</button>
					)}
					<span className="ml-auto flex items-center gap-1.5 text-xs text-zinc-400">
						<span className={`h-2 w-2 rounded-sm ${colors.continuous}`} />
						{t("Gravado")}
					</span>
				</RecordingControls>
				<Timeline key={day} segments={segments} at={at} marked={marked} kept={protections} onSeek={(seconds) => segments.length && go(seconds)} />
				<div className="flex min-h-8 flex-wrap items-center gap-2">
					<button type="button" className={button} disabled={at === null} onClick={() => change("from")}>
						{t("Marcar início")}
					</button>
					<button type="button" className={button} disabled={at === null} onClick={() => change("to")}>
						{t("Marcar fim")}
					</button>
					{(mark.from !== null || mark.to !== null) && (
						<span data-period className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-zinc-200">
							<span className="h-2 w-2 rounded-sm bg-sky-400" />
							{mark.from === null ? "--:--:--" : clock(mark.from)} – {mark.to === null ? "--:--:--" : clock(mark.to)}
						</span>
					)}
					{period && (
						<>
							<button type="button" className={button} onClick={() => void attempt(() => window.myLocalCam.saved.protect(id, ...period))}>
								{t("Proteger trecho")}
							</button>
							<button
								type="button"
								className={button}
								disabled={!!download}
								onClick={() => void attempt(() => startDownload(id, day, ...period))}
							>
								{t("Salvar no computador")}
							</button>
						</>
					)}
					{download && (
						<span className="flex items-center gap-2 text-xs text-zinc-300">
							<span className="tabular-nums">{t("Copiando {0}%", Math.floor((download.done / Math.max(1, download.total)) * 100))}</span>
							<button type="button" className={button} onClick={() => void attempt(window.myLocalCam.saved.cancelDownload)}>
								{t("Cancelar")}
							</button>
						</span>
					)}
					{!!protections.length && (
						<ul aria-label={t("Trechos protegidos")} className="ml-auto flex max-h-20 flex-wrap items-center gap-2 overflow-y-auto">
							{protections.map(({ id: protection, from, to }) => (
								<li key={protection} className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-zinc-200">
									<span className="h-2 w-2 rounded-sm bg-emerald-400" />
									{clock(from)} – {clock(to)}
									<button
										type="button"
										className={`${button} font-sans`}
										aria-label={t("Retirar a proteção de {0}", `${clock(from)} – ${clock(to)}`)}
										onClick={() => void attempt(() => window.myLocalCam.saved.unprotect(protection))}
									>
										{t("Retirar proteção")}
									</button>
								</li>
							))}
						</ul>
					)}
				</div>
			</footer>
		</section>
	);
}
