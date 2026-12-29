import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import type { CameraQuality } from "@shared/settings.types";
import { VideoOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CameraPlayer } from "./components/CameraPlayer";
import { CameraStatus, StatusDot } from "./components/CameraStatus";
import { OutageTime } from "./components/OutageTime";
import { followCamera } from "./lib/cameraHistory";
import { floatingColumns } from "./lib/floatingGrid";
import { type PlayerState, reconnectAll, toggleAudio } from "./lib/player";
import { describeFailure } from "./lib/streamFailure";
import { useFloating } from "./stores/floatingStore";

const ignore = () => {};
const finish = () => void window.myLocalCam.floating.adjust(false);

function FloatingView({
	camera,
	baseUrl,
	quality,
	audio,
}: {
	camera: CameraViewModel;
	baseUrl: string;
	quality: CameraQuality;
	audio: boolean;
}) {
	const [player, setPlayer] = useState<PlayerState | null>(null);
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [hasAudio, setHasAudio] = useState(false);
	useEffect(() => {
		if (video && hasAudio && video.muted === audio) toggleAudio(video);
	}, [video, hasAudio, audio]);

	const [view] = useState(() => Symbol());
	const onState = useCallback(
		(state: PlayerState) => {
			setPlayer(state);
			followCamera(view, camera.id, state);
		},
		[view, camera.id],
	);
	useEffect(() => () => followCamera(view, camera.id, null), [view, camera.id]);
	const down = player?.status === "offline" || player?.status === "stalled";

	return (
		<div data-floating-camera={camera.id} className="relative min-h-0 min-w-0 overflow-hidden">
			<CameraPlayer
				camera={camera}
				baseUrl={baseUrl}
				quality={quality}
				fitMode={camera.fitMode}
				covered={false}
				onState={onState}
				onMedia={setVideo}
				onAudio={setHasAudio}
				onMuted={ignore}
			/>
			{down && (
				<div className="camera-offline-hatch absolute inset-0 flex flex-col items-center justify-center gap-1 p-3 text-center">
					<VideoOff className="h-5 w-5 text-zinc-400" strokeWidth={1.6} />
					<p role="status" className="text-sm font-medium">
						{describeFailure(player, quality).title}
					</p>
					{player.downSince !== null && (
						<p className="font-mono text-xs tabular-nums text-zinc-400">
							<OutageTime since={player.downSince} />
						</p>
					)}
				</div>
			)}
			{player && player.status !== "online" && !down && (
				<div className="absolute right-3 top-2.5">
					<CameraStatus {...player} />
				</div>
			)}
			<div className="camera-label absolute inset-x-3 bottom-2.5 flex items-center gap-2 text-sm font-semibold leading-tight text-white">
				{player && <StatusDot status={player.status} />}
				<span className="truncate">{camera.name}</span>
			</div>
		</div>
	);
}

function useWindowSize() {
	const read = () => ({ width: window.innerWidth, height: window.innerHeight });
	const [size, setSize] = useState(read);
	useEffect(() => {
		const update = () => setSize(read());
		window.addEventListener("resize", update);
		return () => window.removeEventListener("resize", update);
	}, []);
	return size;
}

const STEP = 16;
const ARROWS: Record<string, [number, number]> = {
	ArrowLeft: [-STEP, 0],
	ArrowRight: [STEP, 0],
	ArrowUp: [0, -STEP],
	ArrowDown: [0, STEP],
};

/** Content of the always-on-top window: the cameras, their names and status. */
export default function FloatingCamera() {
	const floating = useFloating();
	const { width, height } = useWindowSize();
	const [baseUrl, setBaseUrl] = useState("");

	useEffect(() => {
		void window.myLocalCam.bridge.getBaseUrl().then(setBaseUrl);
	}, []);

	const [closing, setClosing] = useState(false);
	useEffect(
		() =>
			window.myLocalCam.session.onChange((kind) => {
				if (kind === "closing") setClosing(true);
				if (kind === "resume") reconnectAll();
			}),
		[],
	);

	const adjusting = floating?.adjusting ?? false;
	useEffect(() => {
		if (!adjusting) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" || event.key === "Enter") finish();
			const step = ARROWS[event.key];
			if (!step) return;
			event.preventDefault();
			void window.myLocalCam.floating.nudge(...step, event.shiftKey);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [adjusting]);

	if (!floating || !baseUrl || closing) return null;
	const { cameras, quality, together } = floating;

	return (
		<div className="relative h-screen w-screen overflow-hidden bg-black text-zinc-100">
			{cameras.length ? (
				<div
					className="grid h-full w-full auto-rows-fr gap-px"
					style={{
						gridTemplateColumns: `repeat(${floatingColumns(cameras.length, width, height)}, minmax(0, 1fr))`,
					}}
				>
					{cameras.map((camera) => (
						<FloatingView
							key={camera.id}
							camera={camera}
							baseUrl={baseUrl}
							quality={quality}
							audio={floating.audio && together === 1}
						/>
					))}
				</div>
			) : (
				<p className="flex h-full items-center justify-center p-4 text-center text-sm text-zinc-300">
					{t("Nenhuma câmera para mostrar")}
				</p>
			)}

			{adjusting && (
				<div className="drag-region absolute inset-0 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-white/70 bg-black/60 p-3 text-center">
					<p className="text-xs leading-snug">
						{t("Arraste para mover e puxe as bordas, ou use as setas e Shift + setas.")}
					</p>
					<button
						type="button"
						autoFocus
						onClick={finish}
						className="no-drag rounded-full bg-white px-4 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
					>
						{t("Concluir")}
					</button>
				</div>
			)}
		</div>
	);
}
