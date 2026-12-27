import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { useEffect, useState } from "react";
import { CameraCard } from "../components/CameraCard";
import { LayoutGrid } from "../components/LayoutGrid";
import { chooseQuality, type PlayerState } from "../lib/player";

interface ViewerPageProps {
	adaptive?: boolean;
	onExpandedChange?: (expanded: boolean) => void;
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
	defaultQuality: CameraQuality;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	onStatusChange?: (cameraId: string, state: PlayerState | null) => void;
	onEdit?: (cameraId: string) => void;
	/** What to offer while the layout is empty. Absent in the extra windows. */
	empty?: React.ReactNode;
}

export function ViewerPage({
	layout,
	cameras,
	baseUrl,
	defaultQuality,
	adaptive = false,
	onExpandedChange,
	onFitModeChange,
	onStatusChange,
	onEdit,
	empty,
}: ViewerPageProps) {
	const [expandedQuality, setExpandedQuality] = useState<CameraQuality>();
	const [expandedId, setExpandedId] = useState<string | null>(null);

	useEffect(() => {
		function handleKeydown(event: KeyboardEvent) {
			if (event.key === "Escape") setExpandedId(null);
		}
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	}, []);

	const expandedIndex = cameras.findIndex((camera) => camera.id === expandedId);
	const expandedCamera = expandedIndex >= 0 ? cameras[expandedIndex] : null;

	useEffect(() => {
		onExpandedChange?.(!!expandedCamera);
	}, [onExpandedChange, expandedCamera]);
	useEffect(() => () => onExpandedChange?.(false), [onExpandedChange]);

	if (empty && !layout.tiles.length) return <div className="h-full p-1.5">{empty}</div>;

	return (
		<div className="h-full p-1.5">
			<LayoutGrid
				layout={layout}
				cameras={cameras}
				baseUrl={baseUrl}
				editable={false}
				defaultQuality={defaultQuality}
				adaptive={adaptive}
				expandedId={expandedCamera?.id}
				onExpand={(id, manual) => {
					setExpandedQuality(manual);
					setExpandedId(id);
				}}
				onFitModeChange={onFitModeChange}
				onTilesChange={() => {}}
				onStatusChange={onStatusChange}
				onEdit={onEdit}
			/>

			{expandedCamera && (
				<div className="fixed inset-0 z-50 bg-black">
					<CameraCard
						camera={expandedCamera}
						channelIndex={expandedIndex + 1}
						baseUrl={baseUrl}
						onExpand={() => setExpandedId(null)}
						quality={chooseQuality(defaultQuality, adaptive, true, expandedQuality)}
						onQualityChange={setExpandedQuality}
						onFitModeChange={onFitModeChange}
						onStatusChange={onStatusChange}
						onEdit={onEdit}
						fullscreen
					/>
				</div>
			)}
		</div>
	);
}
