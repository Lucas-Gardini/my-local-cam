import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { useMemo, useState } from "react";
import GridLayout, { type Layout, WidthProvider } from "react-grid-layout";
import { chooseQuality } from "../lib/player";
import { CameraCard } from "./CameraCard";

const ResponsiveGridLayout = WidthProvider(GridLayout);

interface LayoutGridProps {
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
	editable: boolean;
	defaultQuality: CameraQuality;
	adaptive?: boolean;
	expandedId?: string;

	onExpand: (cameraId: string, manual?: CameraQuality) => void;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	onTilesChange: (tiles: CameraLayoutTile[]) => void;
}

export function LayoutGrid({
	layout,
	cameras,
	baseUrl,
	editable,
	defaultQuality,
	adaptive = false,
	expandedId,

	onExpand,
	onFitModeChange,
	onTilesChange,
}: LayoutGridProps) {
	const [manual, setManual] = useState<Record<string, CameraQuality>>({});
	const camerasById = useMemo(() => new Map(cameras.map((camera) => [camera.id, camera])), [cameras]);

	const gridItems: Layout[] = layout.tiles.map((tile) => ({
		i: tile.id,
		x: tile.x,
		y: tile.y,
		w: tile.width,
		h: tile.height,
	}));

	function handleLayoutChange(items: Layout[]) {
		if (!editable) return;
		const byId = new Map(items.map((item) => [item.i, item]));
		const updated = layout.tiles.map((tile) => {
			const item = byId.get(tile.id);
			if (!item) return tile;
			return { ...tile, x: item.x, y: item.y, width: item.w, height: item.h };
		});
		onTilesChange(updated);
	}

	if (layout.tiles.length === 0) {
		return (
			<div className="flex h-full items-center justify-center text-sm text-zinc-500">
				Nenhuma câmera neste layout ainda.
			</div>
		);
	}

	return (
		<ResponsiveGridLayout
			className="layout"
			layout={gridItems}
			cols={layout.columns}
			rowHeight={layout.rowHeight}
			isDraggable={editable}
			isResizable={editable}
			compactType="vertical"
			onLayoutChange={handleLayoutChange}
			draggableCancel="button"
		>
			{layout.tiles.map((tile) => {
				const camera = camerasById.get(tile.cameraId);
				return (
					<div key={tile.id}>
						{camera && camera.id === expandedId ? null : camera ? (
							<CameraCard
								key={camera.id}
								covered={!!expandedId}
								camera={camera}
								baseUrl={baseUrl}
								onExpand={editable ? undefined : () => onExpand(camera.id, manual[camera.id])}
								quality={chooseQuality(defaultQuality, adaptive, false, manual[camera.id])}
								onQualityChange={(value) => {
									setManual((prev) => ({ ...prev, [camera.id]: value }));
								}}
								onFitModeChange={onFitModeChange}
							/>
						) : (
							<div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-zinc-800 text-xs text-zinc-600">
								Câmera removida
							</div>
						)}
					</div>
				);
			})}
		</ResponsiveGridLayout>
	);
}
