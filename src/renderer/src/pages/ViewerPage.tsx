import { useEffect, useState } from "react";
import type { CameraViewModel } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import { CameraCard } from "../components/CameraCard";
import { LayoutGrid } from "../components/LayoutGrid";

interface ViewerPageProps {
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
}

export function ViewerPage({ layout, cameras, baseUrl }: ViewerPageProps) {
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
				onExpand={setExpandedId}
				onTilesChange={() => {}}
			/>

			{expandedCamera && (
				<div
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8"
					onClick={() => setExpandedId(null)}
				>
					<div
						className="h-full w-full max-w-6xl overflow-hidden rounded-xl border border-zinc-700"
						onClick={(event) => event.stopPropagation()}
					>
						<CameraCard camera={expandedCamera} baseUrl={baseUrl} quality="high" />
					</div>
				</div>
			)}
		</div>
	);
}
