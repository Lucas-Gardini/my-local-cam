import { VideoOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CameraPlayer } from "./components/CameraPlayer";
import { CameraStatus, StatusDot } from "./components/CameraStatus";
import { OutageTime } from "./components/OutageTime";
import { followCamera } from "./lib/cameraHistory";
import { type PlayerState, reconnectAll, toggleAudio } from "./lib/player";
import { describeFailure } from "./lib/streamFailure";
import { useFloating } from "./stores/floatingStore";

const ignore = () => {};
const view = Symbol();
const finish = () => void window.myLocalCam.floating.adjust(false);

/** Content of the always-on-top window: one camera, its name and status. */
export default function FloatingCamera() {
	const floating = useFloating();
	const [baseUrl, setBaseUrl] = useState("");
	const [player, setPlayer] = useState<PlayerState | null>(null);
	const [video, setVideo] = useState<HTMLVideoElement | null>(null);
	const [hasAudio, setHasAudio] = useState(false);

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

	const audio = floating?.audio ?? false;
	useEffect(() => {
		if (video && hasAudio && video.muted === audio) toggleAudio(video);
	}, [video, hasAudio, audio]);

	const adjusting = floating?.adjusting ?? false;
	useEffect(() => {
		if (!adjusting) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" || event.key === "Enter") finish();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [adjusting]);

	const cameraId = floating?.camera?.id;
	const onState = useCallback(
		(state: PlayerState) => {
			setPlayer(state);
			if (cameraId) followCamera(view, cameraId, state);
		},
		[cameraId],
	);
	useEffect(() => () => followCamera(view, cameraId ?? "", null), [cameraId]);
	if (!floating || !baseUrl || closing) return null;
	const { camera, quality } = floating;
	const down = player?.status === "offline" || player?.status === "stalled";

	return (
		<div className="relative h-screen w-screen overflow-hidden bg-black text-zinc-100">
			{camera ? (
				<>
					<CameraPlayer
						key={camera.id}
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
						<div
							role="status"
							className="camera-offline-hatch absolute inset-0 flex flex-col items-center justify-center gap-1 p-3 text-center"
						>
							<VideoOff className="h-5 w-5 text-zinc-400" strokeWidth={1.6} />
							<p className="text-sm font-medium">
								{describeFailure(player, quality).title}
							</p>
							{player.downSince !== null && (
								<p className="font-mono text-[11px] tabular-nums text-zinc-400">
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
				</>
			) : (
				<p className="flex h-full items-center justify-center p-4 text-center text-sm text-zinc-300">
					Nenhuma câmera cadastrada
				</p>
			)}

			{adjusting && (
				<div className="drag-region absolute inset-0 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-white/70 bg-black/60 p-3 text-center">
					<p className="text-xs leading-snug">Arraste para mover. Puxe as bordas para redimensionar.</p>
					<button
						type="button"
						autoFocus
						onClick={finish}
						className="no-drag rounded-full bg-white px-4 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
					>
						Concluir
					</button>
				</div>
			)}
		</div>
	);
}
