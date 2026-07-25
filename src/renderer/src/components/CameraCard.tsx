import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { CameraStatus as CameraStatusType, CameraViewModel } from "@shared/camera.types";
import { CameraPlayer } from "./CameraPlayer";
import { CameraStatus } from "./CameraStatus";

interface CameraCardProps {
	camera: CameraViewModel;
	baseUrl: string;
	onExpand?: () => void;
	/** True when filling the whole screen (expanded view) — drops the tile's rounded corners/border. */
	fullscreen?: boolean;
}

export function CameraCard({ camera, baseUrl, onExpand, fullscreen }: CameraCardProps) {
	const [status, setStatus] = useState<CameraStatusType>("connecting");
	const [reloadKey, setReloadKey] = useState(0);
	// Best quality by default; the HD/SD button lets a tile be dropped to the
	// lighter stream independently of the others (e.g. on a slow link).
	const [quality, setQuality] = useState<"low" | "high">("high");

	const streamName = quality === "high" ? camera.highStreamName : camera.lowStreamName;

	return (
		<div
			className={`relative h-full w-full overflow-hidden bg-black ${
				fullscreen ? "" : "rounded-xl border border-zinc-800"
			}`}
			onDoubleClick={onExpand}
		>
			<CameraPlayer
				baseUrl={baseUrl}
				streamName={streamName}
				reloadKey={reloadKey}
				onLoad={() => setStatus("online")}
			/>

			<div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-2">
				<span className="rounded-full bg-black/50 px-2 py-0.5 text-xs font-medium text-zinc-100 backdrop-blur">
					{camera.name}
				</span>
				<CameraStatus status={status} />
			</div>

			<div className="absolute inset-x-2 bottom-2 z-10 flex items-center justify-between">
				<button
					type="button"
					title={quality === "high" ? "Trocar para qualidade baixa (SD)" : "Trocar para qualidade alta (HD)"}
					onClick={() => {
						setStatus("connecting");
						setQuality((current) => (current === "high" ? "low" : "high"));
					}}
					onDoubleClick={(event) => event.stopPropagation()}
					className="rounded-full bg-black/50 px-2 py-1 text-[11px] font-semibold tracking-wide text-zinc-200 backdrop-blur transition-colors hover:bg-black/70"
				>
					{quality === "high" ? "HD" : "SD"}
				</button>

				<button
					type="button"
					title="Recarregar"
					onClick={() => {
						setStatus("connecting");
						setReloadKey((key) => key + 1);
					}}
					onDoubleClick={(event) => event.stopPropagation()}
					className="rounded-full bg-black/50 p-1.5 text-zinc-200 backdrop-blur transition-colors hover:bg-black/70"
				>
					<RefreshCw className="h-3.5 w-3.5" />
				</button>
			</div>
		</div>
	);
}
