import { useEffect, useState } from "react";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { CameraCard } from "../components/CameraCard";
import { LayoutGrid } from "../components/LayoutGrid";

interface ViewerPageProps {
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
	defaultQuality: CameraQuality;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
}

export function ViewerPage({ layout, cameras, baseUrl, defaultQuality, onFitModeChange }: ViewerPageProps) {
	const [expandedId, setExpandedId] = useState<string | null>(null);

	useEffect(() => {
		function handleKeydown(event: KeyboardEvent) {
			if (event.key === "Escape") setExpandedId(null);
		}
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	}, []);

	const expandedCamera = cameras.find((camera) => camera.id === expandedId) ?? null;

	return (
		<div className="h-full">
			<LayoutGrid
				layout={layout}
				cameras={cameras}
				baseUrl={baseUrl}
				editable={false}
				defaultQuality={defaultQuality}
				onExpand={setExpandedId}
				onFitModeChange={onFitModeChange}
				onTilesChange={() => {}}
			/>

			{expandedCamera && (
				<div className="fixed inset-0 z-50 bg-black">
					<CameraCard
						camera={expandedCamera}
						baseUrl={baseUrl}
						onExpand={() => setExpandedId(null)}
						defaultQuality={defaultQuality}
						onFitModeChange={onFitModeChange}
						fullscreen
					/>
				</div>
			)}
		</div>
	);
}
