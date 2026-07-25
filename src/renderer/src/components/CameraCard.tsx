import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { CameraStatus as CameraStatusType, CameraViewModel } from "@shared/camera.types";
import { CameraPlayer } from "./CameraPlayer";
import { CameraStatus } from "./CameraStatus";

interface CameraCardProps {
	camera: CameraViewModel;
	baseUrl: string;
	quality: "low" | "high";
	onExpand?: () => void;
}

export function CameraCard({ camera, baseUrl, quality, onExpand }: CameraCardProps) {
	const [status, setStatus] = useState<CameraStatusType>("connecting");
	const [reloadKey, setReloadKey] = useState(0);

	const streamName = quality === "high" ? camera.highStreamName : camera.lowStreamName;

	return (
		<div className="relative h-full w-full overflow-hidden rounded-xl border border-zinc-800 bg-black">
			<CameraPlayer
				baseUrl={baseUrl}
				streamName={streamName}
				reloadKey={reloadKey}
				onLoad={() => setStatus("online")}
			/>

			{/* Transparent hit-target above the iframe: an <iframe> owns its own document
			    and swallows pointer events, so double-click can't be caught on it directly. */}
			<button
				type="button"
				aria-label={`Ampliar câmera ${camera.name}`}
				className="absolute inset-0 z-10 cursor-pointer bg-transparent"
				onDoubleClick={onExpand}
			/>

			<div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between p-2">
				<span className="rounded-full bg-black/50 px-2 py-0.5 text-xs font-medium text-zinc-100 backdrop-blur">
					{camera.name}
				</span>
				<CameraStatus status={status} />
			</div>

			<button
				type="button"
				title="Recarregar"
				className="absolute bottom-2 right-2 z-20 rounded-full bg-black/50 p-1.5 text-zinc-200 backdrop-blur transition-colors hover:bg-black/70"
				onClick={() => {
					setStatus("connecting");
					setReloadKey((key) => key + 1);
				}}
			>
				<RefreshCw className="h-3.5 w-3.5" />
			</button>
		</div>
	);
}
