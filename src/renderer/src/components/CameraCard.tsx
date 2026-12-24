import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraQuality } from "@shared/settings.types";
import {
	Camera,
	Copy,
	Maximize,
	Minimize,
	RefreshCw,
	VideoOff,
	Volume2,
	VolumeX,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { copyFrame } from "../lib/capture";
import { type PlayerState, toggleAudio } from "../lib/player";
import { CameraPlayer } from "./CameraPlayer";
import { CameraPtz } from "./CameraPtz";
import { CameraStatus } from "./CameraStatus";
import { OutageTime } from "./OutageTime";

interface CameraCardProps {
	camera: CameraViewModel;
	channelIndex?: number;
	baseUrl: string;
	onExpand?: () => void;
	fullscreen?: boolean;
	covered?: boolean;
	quality: CameraQuality;
	onQualityChange: (quality: CameraQuality) => void;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	onStatusChange?: (cameraId: string, state: PlayerState) => void;
}

const iconButton =
	"rounded-full p-1.5 text-zinc-200 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-35";

function formatTimestamp(date: Date) {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	const hh = String(date.getHours()).padStart(2, "0");
	const mm = String(date.getMinutes()).padStart(2, "0");
	const ss = String(date.getSeconds()).padStart(2, "0");
	return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

export function CameraCard({
	camera,
	channelIndex,
	baseUrl,
	onExpand,
	fullscreen = false,
	covered = false,
	quality,
	onQualityChange,
	onFitModeChange,
	onStatusChange,
}: CameraCardProps) {
	const [state, setState] = useState<PlayerState>({
		status: "connecting",
		attempts: 0,
		resolution: null,
		lastFailure: null,
		downSince: null,
	});
	const [reload, setReload] = useState(0);
	const [fitBusy, setFitBusy] = useState(false);
	const [error, setError] = useState("");
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [audio, setAudio] = useState(false);
	const [muted, setMuted] = useState(true);
	const [timestamp, setTimestamp] = useState(() => formatTimestamp(new Date()));
	const card = useRef<HTMLButtonElement>(null);
	const streamName = quality === "high" ? camera.highStreamName : camera.lowStreamName;
	const live = video && state.status === "online" && !covered;
	const showOfflineOverlay = state.status === "offline" || state.status === "stalled";

	useEffect(() => {
		onStatusChange?.(camera.id, state);
	}, [camera.id, state, onStatusChange]);

	useEffect(() => {
		if (!live) return;
		const timer = window.setInterval(() => setTimestamp(formatTimestamp(new Date())), 1000);
		return () => window.clearInterval(timer);
	}, [live]);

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

	function capture(destination: "file" | "clipboard" = "file") {
		if (!live) return;
		setError("");
		setCopied(false);
		try {
			const canvas = document.createElement("canvas");
			canvas.width = video.videoWidth;
			canvas.height = video.videoHeight;
			const context = canvas.getContext("2d");
			if (!context || !canvas.width || !canvas.height) throw new Error();
			context.drawImage(video, 0, 0);
			canvas.toBlob(async (blob) => {
				if (!video.isConnected) return;
				if (!blob) {
					setError("Falha ao capturar imagem.");
					return;
				}
				if (destination === "clipboard") {
					try {
						await copyFrame(blob);
						if (!video.isConnected) return;
						setCopied(true);
						window.clearTimeout(copyTimer.current);
						copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
					} catch {
						if (video.isConnected)
							setError("Não foi possível copiar a imagem. Tente salvar o PNG.");
					}
					return;
				}
				const link = document.createElement("a");
				link.download = `MyLocalCam-${Date.now()}.png`;
				link.href = URL.createObjectURL(blob);
				link.click();
				setTimeout(() => URL.revokeObjectURL(link.href), 30000);
			}, "image/png");
		} catch {
			setError("Falha ao capturar imagem.");
		}
	}

	const channelLabel =
		channelIndex !== undefined ? `CANAL ${String(channelIndex).padStart(2, "0")}` : null;
	const qualityLabel = state.resolution ?? (quality === "high" ? "HD" : "SD");

	return (
		<fieldset
			aria-label={camera.name}
			className={`camera-card group relative h-full w-full min-w-0 overflow-hidden bg-black ${
				fullscreen ? "" : "rounded-md border border-zinc-800/80"
			}`}
			onKeyDown={(event) => {
				if (
					event.repeat ||
					event.altKey ||
					event.ctrlKey ||
					event.metaKey ||
					!live ||
					(event.target as HTMLElement).closest("input,textarea,select,[contenteditable]")
				)
					return;
				if (event.key.toLowerCase() === "m" && audio) toggleAudio(video);
				else if (event.key.toLowerCase() === "s") capture();
				else return;
				event.preventDefault();
			}}
		>
			<CameraPlayer
				key={reload}
				cameraId={camera.id}
				baseUrl={baseUrl}
				streamName={streamName}
				fitMode={camera.fitMode}
				covered={covered}
				onState={setState}
				onMedia={setVideo}
				onAudio={setAudio}
				onMuted={setMuted}
			/>

			{showOfflineOverlay && (
				<div className="camera-offline-hatch pointer-events-auto absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
					<div className="flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-900/70 text-zinc-400">
						<VideoOff className="h-5 w-5" strokeWidth={1.6} />
					</div>
					<div className="space-y-1">
						<p className="text-sm font-medium text-zinc-100">
							{state.status === "stalled" ? "Vídeo parado" : "Sinal interrompido"}
						</p>
						{state.downSince !== null && (
							<p className="font-mono text-[11px] tabular-nums text-zinc-400">
								<OutageTime since={state.downSince} />
							</p>
						)}
					</div>
					<button
						type="button"
						onClick={() => setReload((key) => key + 1)}
						className="mt-1 flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
					>
						<RefreshCw className="h-3.5 w-3.5" />
						Tentar novamente
					</button>
				</div>
			)}

			<button
				type="button"
				ref={card}
				aria-label={camera.name}
				aria-keyshortcuts="M S"
				className={`absolute inset-0 z-[5] h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60 ${
					onExpand && !showOfflineOverlay ? "" : "pointer-events-none"
				}`}
				onDoubleClick={onExpand}
				onClick={(event) => {
					if (event.detail === 0) onExpand?.();
				}}
			/>

			{/* Subtle viewfinder corner brackets */}
			{!fullscreen && (
				<>
					<span className="pointer-events-none absolute left-2 top-2 z-20 h-2.5 w-2.5 border-l border-t border-white/35" />
					<span className="pointer-events-none absolute right-2 top-2 z-20 h-2.5 w-2.5 border-r border-t border-white/35" />
					<span className="pointer-events-none absolute bottom-2 left-2 z-20 h-2.5 w-2.5 border-b border-l border-white/35" />
					<span className="pointer-events-none absolute bottom-2 right-2 z-20 h-2.5 w-2.5 border-b border-r border-white/35" />
				</>
			)}

			{/* Top overlay scrim */}
			<div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between bg-gradient-to-b from-black/75 via-black/30 to-transparent px-3.5 pb-6 pt-3">
				<div className="min-w-0 pr-2">
					<div className="truncate text-sm font-semibold leading-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
						{camera.name}
					</div>
					<div className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-300/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
						{channelLabel ? `${channelLabel} · ${qualityLabel}` : qualityLabel}
					</div>
				</div>
				<CameraStatus {...state} />
			</div>

			{/* Bottom overlay scrim */}
			<div
				className={`absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-end justify-between gap-2 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3.5 pb-2.5 pt-8 transition-opacity ${
					showOfflineOverlay ? "pointer-events-none opacity-0" : "opacity-100"
				}`}
			>
				{copied && (
					<span
						role="status"
						className="absolute bottom-full right-3 mb-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-950 shadow-lg"
					>
						Imagem copiada
					</span>
				)}
				{error && (
					<span className="w-full rounded-md bg-black/85 px-2 py-1 text-[10px] text-red-300">
						{error}
					</span>
				)}

				<div className="flex items-center gap-2">
					<span className="hidden font-mono text-[10px] tabular-nums tracking-wider text-zinc-300/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:inline">
						{timestamp}
					</span>
					<button
						type="button"
						title={quality === "high" ? "Trocar para SD" : "Trocar para HD"}
						onClick={() => onQualityChange(quality === "high" ? "low" : "high")}
						className="rounded-md border border-white/20 bg-black/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-100 backdrop-blur-sm transition-colors hover:border-white/50 hover:bg-black/75"
					>
						{quality === "high" ? "HD" : "SD"}
					</button>
					{camera.onvif && state.status === "online" && !covered && (
						<CameraPtz key={streamName} id={camera.id} />
					)}
				</div>

				<div className="flex items-center gap-0.5 rounded-full bg-black/45 px-1 py-0.5 opacity-75 backdrop-blur-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
					<button
						type="button"
						className={iconButton}
						title={muted ? "Ativar áudio (M)" : "Silenciar (M)"}
						disabled={!live || !audio}
						onClick={() => video && toggleAudio(video)}
					>
						{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
					</button>
					<button
						type="button"
						title="Salvar quadro PNG (S)"
						className={iconButton}
						disabled={!live}
						onClick={() => capture()}
					>
						<Camera size={14} />
					</button>
					<button
						type="button"
						title="Copiar imagem para a área de transferência"
						aria-label="Copiar imagem para a área de transferência"
						className={iconButton}
						disabled={!live}
						onClick={() => capture("clipboard")}
					>
						<Copy size={14} />
					</button>
					<button
						type="button"
						className={iconButton}
						title={
							camera.fitMode === "cover"
								? "Exibir imagem inteira"
								: "Preencher área (pode cortar as bordas)"
						}
						disabled={fitBusy}
						onClick={() => {
							setFitBusy(true);
							setError("");
							void onFitModeChange(camera.id, camera.fitMode === "cover" ? "contain" : "cover")
								.catch(() => setError("Não foi possível salvar o enquadramento."))
								.finally(() => setFitBusy(false));
						}}
					>
						{camera.fitMode === "cover" ? <Minimize size={14} /> : <Maximize size={14} />}
					</button>
					<button
						type="button"
						className={iconButton}
						title="Recarregar"
						onClick={() => setReload((key) => key + 1)}
					>
						<RefreshCw size={14} />
					</button>
				</div>
			</div>
		</fieldset>
	);
}
