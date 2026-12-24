import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraQuality } from "@shared/settings.types";
import { Camera, Copy, Maximize, Minimize, RefreshCw, Volume2, VolumeX } from "lucide-react";
import { copyFrame } from "../lib/capture";
import { useLayoutEffect, useRef, useState } from "react";
import { type PlayerState, toggleAudio } from "../lib/player";
import { CameraPlayer } from "./CameraPlayer";
import { CameraPtz } from "./CameraPtz";
import { CameraStatus } from "./CameraStatus";

interface CameraCardProps {
	camera: CameraViewModel;
	baseUrl: string;
	onExpand?: () => void;
	fullscreen?: boolean;
	covered?: boolean;
	quality: CameraQuality;
	onQualityChange: (quality: CameraQuality) => void;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
}

const button =
	"rounded-full bg-black/60 p-1.5 text-zinc-200 backdrop-blur transition-colors hover:bg-black/80 disabled:opacity-40";
export function CameraCard({
	camera,
	baseUrl,
	onExpand,
	fullscreen = false,
	covered = false,
	quality,
	onQualityChange,
	onFitModeChange,
}: CameraCardProps) {
	const [state, setState] = useState<PlayerState>({
		status: "connecting",
		attempts: 0,
		resolution: null,
		lastFailure: null,
	});
	const [reload, setReload] = useState(0);
	const [fitBusy, setFitBusy] = useState(false);
	const [error, setError] = useState("");
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [audio, setAudio] = useState(false);
	const [muted, setMuted] = useState(true);
	const card = useRef<HTMLButtonElement>(null);
	const streamName = quality === "high" ? camera.highStreamName : camera.lowStreamName;
	const live = video && state.status === "online" && !covered;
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
						if (video.isConnected) setError("Não foi possível copiar a imagem. Tente salvar o PNG.");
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

	return (
		<fieldset
			aria-label={camera.name}
			className={`relative min-w-0 h-full w-full overflow-hidden bg-black ${fullscreen ? "" : "rounded-xl border border-zinc-800"}`}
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
				baseUrl={baseUrl}
				streamName={streamName}
				fitMode={camera.fitMode}
				covered={covered}
				onState={setState}
				onMedia={setVideo}
				onAudio={setAudio}
				onMuted={setMuted}
			/>
			<button
				type="button"
				ref={card}
				aria-label={camera.name}
				aria-keyshortcuts="M S"
				className={`absolute inset-0 h-full w-full focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 ${onExpand ? "" : "pointer-events-none"}`}
				onDoubleClick={onExpand}
				onClick={(event) => {
					if (event.detail === 0) onExpand?.();
				}}
			/>
			<div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-2">
				<span className="truncate rounded-full bg-black/50 px-2 py-0.5 text-xs font-medium text-zinc-100 backdrop-blur">
					{camera.name}
				</span>
				<CameraStatus {...state} />
			</div>
			<div className="absolute inset-x-2 bottom-2 z-10 flex flex-wrap items-center gap-1 text-zinc-100">
				{copied && (
					<span
						role="status"
						className="absolute bottom-full right-0 mb-1 rounded-md bg-black/80 px-2 py-1 text-xs text-white"
					>
						Imagem copiada
					</span>
				)}
				{error && (
					<span className="w-full rounded bg-red-950/80 px-2 py-1 text-[10px] text-red-200">{error}</span>
				)}
				<button
					type="button"
					title={quality === "high" ? "Trocar para SD" : "Trocar para HD"}
					onClick={() => onQualityChange(quality === "high" ? "low" : "high")}
					className="rounded-full bg-black/60 px-2 py-1 text-[11px] font-semibold"
				>
					{quality === "high" ? "HD" : "SD"}
				</button>
				{camera.onvif && state.status === "online" && !covered && (
					<CameraPtz key={streamName} id={camera.id} />
				)}
				<button
					type="button"
					className={`ml-auto ${button}`}
					title={muted ? "Ativar áudio (M)" : "Silenciar (M)"}
					disabled={!live || !audio}
					onClick={() => video && toggleAudio(video)}
				>
					{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
				</button>
				<button
					type="button"
					title="Salvar quadro PNG (S)"
					className={button}
					disabled={!live}
					onClick={() => capture()}
				>
					<Camera size={14} />
				</button>
				<button
					type="button"
					title="Copiar imagem para a área de transferência"
					aria-label="Copiar imagem para a área de transferência"
					className={button}
					disabled={!live}
					onClick={() => capture("clipboard")}
				>
					<Copy size={14} />
				</button>
				<button
					type="button"
					className={button}
					title={
						camera.fitMode === "cover" ? "Exibir imagem inteira" : "Preencher área (pode cortar as bordas)"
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
					className={button}
					title="Recarregar"
					onClick={() => setReload((key) => key + 1)}
				>
					<RefreshCw size={14} />
				</button>
			</div>
		</fieldset>
	);
}
