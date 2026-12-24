import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { useEffect, useState } from "react";
import { CameraCard } from "../components/CameraCard";
import { LayoutGrid } from "../components/LayoutGrid";

import { chooseQuality } from "../lib/player";

interface ViewerPageProps {
	adaptive?: boolean;
	onExpandedChange?: (expanded: boolean) => void;
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
	defaultQuality: CameraQuality;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
}

export function ViewerPage({
	layout,
	cameras,
	baseUrl,
	defaultQuality,
	adaptive = false,
	onExpandedChange,
	onFitModeChange,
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

	const expandedCamera = cameras.find((camera) => camera.id === expandedId) ?? null;

	useEffect(() => {
		onExpandedChange?.(!!expandedCamera);
	}, [onExpandedChange, expandedCamera]);
	useEffect(() => () => onExpandedChange?.(false), [onExpandedChange]);
	return (
		<div className="h-full">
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
			/>

			{expandedCamera && (
				<div className="fixed inset-0 z-50 bg-black">
					<CameraCard
						camera={expandedCamera}
						baseUrl={baseUrl}
						onExpand={() => setExpandedId(null)}
						quality={chooseQuality(defaultQuality, adaptive, true, expandedQuality)}
						onQualityChange={setExpandedQuality}
						onFitModeChange={onFitModeChange}
						fullscreen
					/>
				</div>
			)}
		</div>
	);
}
