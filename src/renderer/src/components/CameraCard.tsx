import { t } from "@shared/i18n";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import { type Orientation, pictureMatrix } from "@shared/orientation";
import type { CameraQuality } from "@shared/settings.types";
import {
	Aperture,
	Camera,
	CircleDot,
	Copy,
	FlipHorizontal2,
	History,
	Maximize,
	Minimize,
	Pencil,
	RefreshCw,
	RotateCw,
	Radar,
	SlidersHorizontal,
	Square,
	VideoOff,
	Volume2,
	VolumeX,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { photoName } from "@shared/photoName";
import { copyFrame } from "../lib/capture";
import { CLIP_LIMIT_SECONDS } from "@shared/clips";
import { followCamera } from "../lib/cameraHistory";
import { useClip } from "../lib/clips";
import { announcePhotos, registerPhoto, savePicture } from "../lib/photos";
import { type PlayerState, toggleAudio } from "../lib/player";
import { forgetRefusal } from "../lib/passwordGuard";
import { createReveal } from "../lib/reveal";
import { describeFailure } from "../lib/streamFailure";
import { useFisheye } from "../lib/useFisheye";
import { useZoom } from "../lib/useZoom";
import { formatZoom, visibleRect } from "../lib/zoom";
import { useServer } from "../stores/serverStore";
import { CameraPlayer } from "./CameraPlayer";
import { CameraPtz } from "./CameraPtz";
import { CameraStatus } from "./CameraStatus";
import { FisheyePanel } from "./FisheyePanel";
import { OutageTime } from "./OutageTime";
import { TalkbackButton } from "./TalkbackButton";

interface CameraCardProps {
	camera: CameraViewModel;
	channelIndex?: number;
	baseUrl: string;
	onExpand?: () => void;
	fullscreen?: boolean;
	covered?: boolean;
	/** Changing it, as when another layout opens, resets the digital zoom. */
	layoutId?: string;
	quality: CameraQuality;
	onQualityChange: (quality: CameraQuality) => void;
	/** Present while the quality was chosen by hand. */
	onQualityReset?: () => void;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	/** Present only where there is room for the buttons. */
	onOrientationChange?: (cameraId: string, orientation: Orientation) => Promise<void>;
	onStatusChange?: (cameraId: string, state: PlayerState | null) => void;
	/** Present where the recordings can be opened. */
	onRecordings?: () => void;
	/** Absent where cameras can't be edited. */
	onEdit?: (cameraId: string) => void;
	/** Looks for a camera that may have changed its IP. */
	onFind?: (cameraId: string) => void;
}

const iconButton =
	"rounded-full p-1.5 text-zinc-200 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-35";

const action =
	"flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors";
const mainAction = `${action} bg-white text-zinc-950 hover:bg-zinc-200`;
const otherAction = `${action} border border-zinc-600 bg-zinc-950/70 text-zinc-100 hover:border-zinc-400`;

const formatClip = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const fade = "transition-opacity duration-200 motion-reduce:transition-none";

export function CameraCard({
	camera,
	channelIndex,
	baseUrl,
	onExpand,
	fullscreen = false,
	covered = false,
	layoutId = "",
	quality,
	onQualityChange,
	onQualityReset,
	onFitModeChange,
	onOrientationChange,
	onStatusChange,
	onRecordings,
	onEdit,
	onFind,
}: CameraCardProps) {
	const [state, setState] = useState<PlayerState>({
		status: "connecting",
		attempts: 0,
		resolution: null,
		lastFailure: null,
		reason: null,
		downSince: null,
	});
	const server = useServer();
	const [reload, setReload] = useState(0);
	const [fitBusy, setFitBusy] = useState(false);
	const [error, setError] = useState("");
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [audio, setAudio] = useState(false);
	const [muted, setMuted] = useState(true);
	const card = useRef<HTMLButtonElement>(null);
	const area = useRef<HTMLFieldSetElement>(null);
	const ffmpegMissing = camera.captureUnavailable === "ffmpeg-missing";
	const live = !ffmpegMissing && video && state.status === "online" && !covered;
	const fisheye = useFisheye(area, live ? video : null, camera.id, fullscreen, camera.orientation, () =>
		setError(t("Não foi possível corrigir a imagem nesta placa de vídeo.")),
	);
	const [lensOpen, setLensOpen] = useState(false);
	// Without onExpand this is the layout editor, where dragging moves the tile.
	const zoom = useZoom(area, video, camera.fitMode, !!onExpand && !covered && !fisheye.on, layoutId, camera.orientation);
	const pointer = fisheye.shown ? fisheye : zoom;
	const showOfflineOverlay = !ffmpegMissing && (state.status === "offline" || state.status === "stalled");
	const failure = describeFailure(state, quality);
	const reconnect = () => {
		forgetRefusal(camera.id);
		setReload((key) => key + 1);
	};

	useEffect(() => {
		onStatusChange?.(camera.id, state);
	}, [camera.id, state, onStatusChange]);
	useEffect(() => () => onStatusChange?.(camera.id, null), [camera.id, onStatusChange]);

	const [view] = useState(() => Symbol());
	useEffect(() => followCamera(view, camera.id, state), [view, camera.id, state]);
	useEffect(() => () => followCamera(view, camera.id, null), [view, camera.id]);

	const [details, setDetails] = useState(false);
	const isFullscreen = useRef(fullscreen);
	isFullscreen.current = fullscreen;
	const [reveal] = useState(() =>
		createReveal(setDetails, () => isFullscreen.current || !!document.fullscreenElement),
	);
	useEffect(() => {
		document.addEventListener("fullscreenchange", reveal.wake);
		return () => {
			document.removeEventListener("fullscreenchange", reveal.wake);
			reveal.dispose();
		};
	}, [reveal]);
	const shown = details ? "opacity-100" : "opacity-0";
	const adjusting = lensOpen && fisheye.shown;
	useEffect(() => {
		if (!adjusting) return;
		reveal.hold(true);
		return () => reveal.hold(false);
	}, [adjusting, reveal]);

	useLayoutEffect(() => {
		if (fullscreen) card.current?.focus();
	}, [fullscreen]);
	useLayoutEffect(() => {
		const group = card.current?.parentElement;
		if (group) group.inert = covered;
	}, [covered]);

	const [copied, setCopied] = useState(false);
	const copyTimer = useRef<number>();
	useLayoutEffect(() => {
		setCopied(false);
		return () => window.clearTimeout(copyTimer.current);
	}, [video]);

	async function takePicture(): Promise<Blob> {
		if (!live) throw new Error(t("Falha ao capturar imagem."));
		if (fisheye.shown) {
			const blob = await fisheye.picture();
			if (blob) return blob;
			throw new Error(t("Falha ao capturar imagem."));
		}
		const canvas = document.createElement("canvas");
		const part = visibleRect(zoom.view, zoom.frame());
		canvas.width = part.width;
		canvas.height = part.height;
		const context = canvas.getContext("2d");
		if (context && canvas.width && canvas.height) {
			const [a, b, c, d, e, f] = pictureMatrix(camera.orientation, video.videoWidth, video.videoHeight);
			context.setTransform(a, b, c, d, e - part.x, f - part.y);
			context.drawImage(video, 0, 0);
			const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
			if (blob) return blob;
		}
		throw new Error(t("Falha ao capturar imagem."));
	}
	const take = useRef(takePicture);
	take.current = takePicture;
	const pictured = !!live;
	useEffect(() => (pictured ? registerPhoto(camera.id, () => take.current()) : undefined), [pictured, camera.id]);

	async function capture(destination: "file" | "clipboard" = "file") {
		if (!live) return;
		setError("");
		setCopied(false);
		let blob: Blob;
		try {
			blob = await takePicture();
		} catch {
			setError(t("Falha ao capturar imagem."));
			return;
		}
		if (!video.isConnected) return;
		if (destination === "clipboard") {
			try {
				await copyFrame(blob);
				if (!video.isConnected) return;
				setCopied(true);
				window.clearTimeout(copyTimer.current);
				copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
			} catch {
				if (video.isConnected) setError(t("Não foi possível copiar a imagem. Tente salvar o PNG."));
			}
			return;
		}
		try {
			if (await savePicture(camera.id, blob)) {
				announcePhotos({ saved: 1, failed: 0 });
				return;
			}
		} catch (error) {
			announcePhotos({ saved: 0, failed: 1, message: (error as Error).message });
			return;
		}
		const link = document.createElement("a");
		link.download = photoName(camera.name, new Date());
		link.href = URL.createObjectURL(blob);
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 30000);
	}

	const clip = useClip(camera.id, quality, fullscreen);
	const canRecord = fullscreen && !clip.busy && (!!live || clip.seconds !== null);

	const { rotation, mirrored } = camera.orientation;
	function turn(orientation: Orientation) {
		setFitBusy(true);
		setError("");
		void onOrientationChange?.(camera.id, orientation)
			.catch(() => setError(t("Não foi possível salvar a posição da imagem.")))
			.finally(() => setFitBusy(false));
	}

	const channelLabel =
		channelIndex !== undefined ? `CANAL ${String(channelIndex).padStart(2, "0")}` : null;
	const qualityLabel = state.resolution ?? (quality === "high" ? "HD" : "SD");

	return (
		<fieldset
			ref={area}
			aria-label={camera.name}
			className={`camera-card relative h-full w-full min-w-0 overflow-hidden bg-black ${
				fullscreen ? "" : "rounded-md border border-zinc-800/80"
			} ${details ? "" : "cursor-none [&_*]:cursor-none"}`}
			onPointerMove={(event) => reveal.pointer(true, event.pointerType === "touch")}
			onPointerDown={(event) => reveal.pointer(true, event.pointerType === "touch")}
			onPointerLeave={(event) => reveal.pointer(false, event.pointerType === "touch")}
			onFocus={(event) => reveal.focus(event.target.matches(":focus-visible"))}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) reveal.focus(false);
			}}
			onKeyDown={(event) => {
				reveal.wake();
				if (
					event.altKey ||
					event.ctrlKey ||
					event.metaKey ||
					(event.target as HTMLElement).closest("input,textarea,select,[contenteditable]")
				)
					return;
				if (!showOfflineOverlay && pointer.key(event.key, event.shiftKey)) {
					event.preventDefault();
					return;
				}
				if (event.repeat) return;
				if (event.key.toLowerCase() === "g" && canRecord) {
					event.preventDefault();
					void clip.toggle();
					return;
				}
				if (!live) return;
				if (event.key.toLowerCase() === "m" && audio) toggleAudio(video);
				else if (event.key.toLowerCase() === "s") void capture();
				else return;
				event.preventDefault();
			}}
		>
			<div
				className="h-full w-full origin-top-left"
				style={
					zoom.zoomed
						? {
								transform: `translate(${zoom.view.x * 100}%, ${zoom.view.y * 100}%) scale(${zoom.view.scale})`,
							}
						: undefined
				}
			>
				{!ffmpegMissing && (
					<CameraPlayer
						reload={reload}
						camera={camera}
						baseUrl={baseUrl}
						quality={quality}
						fitMode={camera.fitMode}
						covered={covered}
						onState={setState}
						onMedia={setVideo}
						onAudio={setAudio}
						onMuted={setMuted}
					/>
				)}
			</div>

			{fisheye.shown && (
				<canvas
					ref={fisheye.canvas}
					role="img"
					aria-label={t("{0}, imagem corrigida", camera.name)}
					className="pointer-events-none absolute inset-0 h-full w-full"
				/>
			)}

			{ffmpegMissing && (
				<div className="camera-offline-hatch pointer-events-auto absolute [container-type:size] inset-0 z-10 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
					<div className="flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-950/70 text-zinc-400">
						<VideoOff className="h-5 w-5" strokeWidth={1.6} />
					</div>
					<div className="space-y-1">
						<p className="text-sm font-medium text-zinc-100">{t("ffmpeg não instalado")}</p>
						<p className="mx-auto hidden max-w-xs text-xs leading-snug text-zinc-400 [@container(min-height:240px)]:block">
							{t("Instale o FFmpeg para usar esta webcam USB.")}
						</p>
					</div>
					{onEdit && (
						<button type="button" onClick={() => onEdit(camera.id)} className={mainAction}>
							<Pencil className="h-3.5 w-3.5" />
							{t("Editar câmera")}
						</button>
					)}
				</div>
			)}

			{showOfflineOverlay && (
				<div className="camera-offline-hatch pointer-events-auto absolute [container-type:size] inset-0 z-10 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
					<div className="flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-950/70 text-zinc-400">
						<VideoOff className="h-5 w-5" strokeWidth={1.6} />
					</div>
					<div className="space-y-1">
						<p className="text-sm font-medium text-zinc-100">
							{failure.title}
						</p>
						{state.downSince !== null && (
							<p className="font-mono text-xs tabular-nums text-zinc-400">
								<OutageTime since={state.downSince} />
							</p>
						)}
						{failure.hint && (
							<p className="mx-auto hidden max-w-xs text-xs leading-snug text-zinc-400 [@container(min-height:240px)]:block">
								{failure.hint}
							</p>
						)}
					</div>
					<div className="mt-1 flex flex-wrap justify-center gap-2">
						{failure.action === "edit" && onEdit && (
							<button type="button" onClick={() => onEdit(camera.id)} className={mainAction}>
								<Pencil className="h-3.5 w-3.5" />
								{t("Editar câmera")}
							</button>
						)}
						{failure.action === "sd" && (
							<button type="button" onClick={() => onQualityChange("low")} className={mainAction}>
								{t("Usar SD")}
							</button>
						)}
						{onFind && camera.findable && (state.reason === "timeout" || state.reason === "unavailable") && (
							<button type="button" onClick={() => onFind(camera.id)} className={otherAction}>
								<Radar className="h-3.5 w-3.5" />
								{t("Procurar na rede")}
							</button>
						)}
						{/* What the server kept does not depend on the camera being up. */}
						{onRecordings && server && (
							<button type="button" onClick={onRecordings} className={otherAction}>
								<History className="h-3.5 w-3.5" />
								{t("Gravações")}
							</button>
						)}
						<button
							type="button"
							onClick={reconnect}
							className={
								failure.action === "sd" || (failure.action === "edit" && onEdit)
									? otherAction
									: mainAction
							}
						>
							<RefreshCw className="h-3.5 w-3.5" />
							{t("Tentar novamente")}
						</button>
					</div>
				</div>
			)}

			<button
				type="button"
				ref={card}
				aria-label={camera.name}
				aria-keyshortcuts="M S + - 0"
				tabIndex={onExpand ? undefined : -1}
				className={`absolute inset-0 z-[5] h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60 ${
					onExpand && !showOfflineOverlay && !ffmpegMissing ? "" : "pointer-events-none"
				} ${
					zoom.zoomed || fisheye.shown
						? `touch-none ${pointer.dragging ? "cursor-grabbing" : "cursor-grab"}`
						: "cursor-default"
				}`}
				{...pointer.drag}
				onDoubleClick={() => {
					if (!pointer.dragged()) onExpand?.();
				}}
				onClick={(event) => {
					if (event.detail === 0) onExpand?.();
				}}
			/>

			{/* Gradients and corner brackets, only along with the details */}
			<div className={`pointer-events-none absolute inset-0 z-20 ${fade} ${shown}`}>
				<div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/70 to-transparent" />
				<div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
				{!fullscreen && (
					<>
						<span className="absolute left-2 top-2 h-2.5 w-2.5 border-l border-t border-white/35" />
						<span className="absolute right-2 top-2 h-2.5 w-2.5 border-r border-t border-white/35" />
						<span className="absolute bottom-2 left-2 h-2.5 w-2.5 border-b border-l border-white/35" />
						<span className="absolute bottom-2 right-2 h-2.5 w-2.5 border-b border-r border-white/35" />
					</>
				)}
			</div>

			{/* Never hidden: the user must always see that it is recording */}
			{clip.seconds !== null && (
				<button
					type="button"
					title={t("Terminar o trecho (G)")}
					disabled={clip.busy}
					onClick={() => void clip.toggle()}
					className="absolute left-3.5 top-3 z-30 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 font-mono text-xs tabular-nums text-white transition-colors hover:bg-black"
				>
					<span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500 motion-reduce:animate-none" />
					{t("Gravando")} {formatClip(clip.seconds)} / {formatClip(CLIP_LIMIT_SECONDS)}
				</button>
			)}

			{/* Anything other than live stays visible */}
			{!ffmpegMissing && (
				<div
					className={`pointer-events-none absolute right-3.5 top-3 z-20 flex ${fade} ${
						state.status === "online" ? shown : "opacity-100"
					}`}
				>
					<CameraStatus {...state} />
				</div>
			)}

			{/* The name sits at the bottom, away from the date most cameras burn in at the top.
			    When space is short the controls wrap above it, so the name never moves. */}
			<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-wrap-reverse items-end justify-between gap-x-3 gap-y-1.5 px-3.5 pb-3 [container-type:inline-size]">
				{adjusting && video && fisheye.lens && (
					<FisheyePanel video={video} lens={fisheye.lens} onChange={fisheye.setLens} />
				)}
				{copied && (
					<span
						role="status"
						className="absolute bottom-full right-3 mb-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-zinc-950 shadow-lg"
					>
						{t("Imagem copiada")}
					</span>
				)}
				{error && (
					<span
						role="alert"
						className="absolute inset-x-3 bottom-full mb-1 rounded-md bg-black/85 px-2 py-1 text-xs text-red-300"
					>
						{error}
					</span>
				)}

				<div className="min-w-0 max-w-full">
					<div
						className={`camera-label truncate font-mono text-xs uppercase tracking-[0.14em] text-zinc-200 ${fade} ${shown}`}
					>
						{channelLabel ? `${channelLabel} · ${qualityLabel}` : qualityLabel}
					</div>
					<div className="camera-label mt-0.5 flex items-center gap-1.5 text-sm font-semibold leading-tight text-white">
						<span className="truncate">{camera.name}</span>
						{live && audio && !muted && (
							<Volume2 size={13} role="img" aria-label={t("Áudio ligado")} className="shrink-0" />
						)}
						{zoom.zoomed && (
							<button
								type="button"
								title={t("Zoom digital: voltar ao normal (0)")}
								aria-label={t("Zoom digital {0}, voltar ao normal", formatZoom(zoom.view.scale))}
								onClick={zoom.reset}
								className="pointer-events-auto shrink-0 rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-xs tabular-nums text-zinc-100 transition-colors hover:bg-black/85"
							>
								{formatZoom(zoom.view.scale)}
							</button>
						)}
					</div>
				</div>

				<div
					className={`flex flex-wrap items-center justify-end gap-2 ${fade} ${
						showOfflineOverlay || ffmpegMissing
							? "invisible"
							: details
								? "pointer-events-auto opacity-100"
								: "opacity-0"
					}`}
				>
					<button
						type="button"
						title={quality === "high" ? t("Trocar para SD") : t("Trocar para HD")}
						onClick={() => onQualityChange(quality === "high" ? "low" : "high")}
						className="rounded-md border border-white/20 bg-black/50 px-1.5 py-0.5 font-mono text-xs font-semibold text-zinc-100 backdrop-blur-sm transition-colors hover:border-white/50 hover:bg-black/75"
					>
						{quality === "high" ? "HD" : "SD"}
					</button>
					{onQualityReset && (
						<button
							type="button"
							title={t("Voltar à qualidade padrão")}
							onClick={onQualityReset}
							className="rounded-md border border-white/20 bg-black/50 px-1.5 py-0.5 text-xs font-medium text-zinc-100 backdrop-blur-sm transition-colors hover:border-white/50 hover:bg-black/75"
						>
							{t("Padrão")}
						</button>
					)}
					{onRecordings && (camera.recordings || server) && (
						<button
							type="button"
							title={server ? t("Ver o que foi gravado") : t("Ver o que o DVR gravou")}
							aria-label={t("Gravações")}
							onClick={onRecordings}
							className="flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1.5 text-xs font-medium text-zinc-100 backdrop-blur-sm transition-colors hover:bg-black/75"
						>
							<History size={14} />
							{/* Only the icon in a small tile. */}
							<span className="hidden [@container(min-width:480px)]:inline">{t("Gravações")}</span>
						</button>
					)}
					{camera.ptz && state.status === "online" && !covered && (
						<CameraPtz key={quality} id={camera.id} orientation={camera.orientation} onOpenChange={reveal.hold} />
					)}
					<div className="flex items-center gap-0.5 rounded-full bg-black/45 px-1 py-0.5 backdrop-blur-sm">
						<button
							type="button"
							className={iconButton}
							title={muted ? t("Ativar áudio (M)") : t("Silenciar (M)")}
							disabled={!live || !audio}
							onClick={() => video && toggleAudio(video)}
						>
							{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
						</button>
						{fullscreen && live && video && (
							<TalkbackButton id={camera.id} baseUrl={baseUrl} quality={quality} video={video} className={iconButton}
								onError={setError} onHold={reveal.hold} />
						)}
						<button
							type="button"
							title={t("Salvar quadro PNG (S)")}
							className={iconButton}
							disabled={!live}
							onClick={() => void capture()}
						>
							<Camera size={14} />
						</button>
						<button
							type="button"
							title={t("Copiar imagem para a área de transferência")}
							aria-label={t("Copiar imagem para a área de transferência")}
							className={iconButton}
							disabled={!live}
							onClick={() => void capture("clipboard")}
						>
							<Copy size={14} />
						</button>
						<button
							type="button"
							className={iconButton}
							title={
								camera.fitMode === "cover"
									? t("Exibir imagem inteira")
									: t("Preencher área (pode cortar as bordas)")
							}
							disabled={fitBusy}
							onClick={() => {
								setFitBusy(true);
								setError("");
								void onFitModeChange(camera.id, camera.fitMode === "cover" ? "contain" : "cover")
									.catch(() => setError(t("Não foi possível salvar o enquadramento.")))
									.finally(() => setFitBusy(false));
							}}
						>
							{camera.fitMode === "cover" ? <Minimize size={14} /> : <Maximize size={14} />}
						</button>
						{fullscreen && (
							<button
								type="button"
								className={iconButton}
								title={clip.seconds === null ? t("Gravar trecho (G)") : t("Terminar o trecho (G)")}
								disabled={!canRecord}
								onClick={() => void clip.toggle()}
							>
								{clip.seconds === null ? <CircleDot size={14} /> : <Square size={14} />}
							</button>
						)}
						{fullscreen && (
							<button
								type="button"
								className={`${iconButton} ${fisheye.on ? "bg-white/20" : ""}`}
								title={t("Corrigir imagem olho de peixe")}
								aria-pressed={fisheye.on}
								disabled={!live}
								onClick={fisheye.toggle}
							>
								<Aperture size={14} />
							</button>
						)}
						{fisheye.shown && (
							<button
								type="button"
								className={iconButton}
								title={t("Ajustar a lente")}
								aria-expanded={lensOpen}
								onClick={() => setLensOpen(!lensOpen)}
							>
								<SlidersHorizontal size={14} />
							</button>
						)}
						{onOrientationChange && (
							<>
								<button
									type="button"
									className={iconButton}
									title={t("Girar 90°")}
									disabled={fitBusy}
									onClick={() => turn({ rotation: ((rotation + 90) % 360) as Orientation["rotation"], mirrored })}
								>
									<RotateCw size={14} />
								</button>
								<button
									type="button"
									className={iconButton}
									title={t("Espelhar")}
									aria-pressed={mirrored}
									disabled={fitBusy}
									onClick={() => turn({ rotation, mirrored: !mirrored })}
								>
									<FlipHorizontal2 size={14} />
								</button>
							</>
						)}
						<button
							type="button"
							className={iconButton}
							title={t("Recarregar")}
							onClick={reconnect}
						>
							<RefreshCw size={14} />
						</button>
					</div>
				</div>
			</div>
		</fieldset>
	);
}
