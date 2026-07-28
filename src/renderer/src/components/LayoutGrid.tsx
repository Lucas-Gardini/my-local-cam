import { useMemo } from "react";
import GridLayout, { WidthProvider, type Layout } from "react-grid-layout";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { CameraCard } from "./CameraCard";

const ResponsiveGridLayout = WidthProvider(GridLayout);

interface LayoutGridProps {
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
	editable: boolean;
	defaultQuality: CameraQuality;
	onExpand: (cameraId: string) => void;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	onTilesChange: (tiles: CameraLayoutTile[]) => void;
}

export function LayoutGrid({
	layout,
	cameras,
	baseUrl,
	editable,
	defaultQuality,
	onExpand,
	onFitModeChange,
	onTilesChange,
}: LayoutGridProps) {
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
						{camera ? (
							<CameraCard
								camera={camera}
								baseUrl={baseUrl}
								onExpand={() => onExpand(camera.id)}
								defaultQuality={defaultQuality}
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
