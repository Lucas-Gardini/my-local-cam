import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import GridLayout, { type Layout, WidthProvider } from "react-grid-layout";
import { chooseQuality, type PlayerState } from "../lib/player";
import { CameraCard } from "./CameraCard";
import { PausedCamera } from "./PausedCamera";

const ResponsiveGridLayout = WidthProvider(GridLayout);
const GRID_MARGIN: [number, number] = [6, 6];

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
	/** Brings a paused camera back. */
	onActivate: (cameraId: string) => Promise<void>;
	onTilesChange: (tiles: CameraLayoutTile[]) => void;
	onStatusChange?: (cameraId: string, state: PlayerState | null) => void;
	onEdit?: (cameraId: string) => void;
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
	onActivate,
	onTilesChange,
	onStatusChange,
	onEdit,
}: LayoutGridProps) {
	const [manual, setManual] = useState<Record<string, CameraQuality>>({});
	const [containerHeight, setContainerHeight] = useState<number>(0);
	const wrapperRef = useRef<HTMLDivElement>(null);

	const empty = layout.tiles.length === 0;
	useLayoutEffect(() => {
		const el = wrapperRef.current;
		if (!el) return;
		setContainerHeight(el.getBoundingClientRect().height);
		const observer = new ResizeObserver((entries) => {
			for (const entry of entries) {
				setContainerHeight(entry.contentRect.height);
			}
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [empty]);

	const camerasById = useMemo(
		() => new Map(cameras.map((camera) => [camera.id, camera])),
		[cameras],
	);
	const channelIndexById = useMemo(
		() => new Map(cameras.map((camera, index) => [camera.id, index + 1])),
		[cameras],
	);

	const gridItems: Layout[] = layout.tiles.map((tile) => ({
		i: tile.id,
		x: tile.x,
		y: tile.y,
		w: tile.width,
		h: tile.height,
	}));

	const maxRows = layout.tiles.reduce((max, tile) => Math.max(max, tile.y + tile.height), 0);
	const computedRowHeight =
		containerHeight > 0 && maxRows > 0
			? Math.max(
					editable ? 32 : 24,
					Math.floor((containerHeight - GRID_MARGIN[1] * maxRows) / maxRows),
				)
			: layout.rowHeight;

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
			<div className="flex h-full items-center justify-center rounded-xl border border-dashed border-zinc-800 text-sm text-zinc-500">
				Nenhuma câmera neste layout ainda.
			</div>
		);
	}

	return (
		<div ref={wrapperRef} className="h-full w-full">
			<ResponsiveGridLayout
				className="layout"
				layout={gridItems}
				cols={layout.columns}
				rowHeight={computedRowHeight}
				margin={GRID_MARGIN}
				containerPadding={[0, 0]}
				isDraggable={editable}
				isResizable={editable}
				compactType="vertical"
				onLayoutChange={handleLayoutChange}
				draggableCancel="button"
			>
				{layout.tiles.map((tile) => {
					const camera = camerasById.get(tile.cameraId);
					return (
						<div key={tile.id} className="overflow-hidden">
							{camera && !camera.enabled ? (
								<PausedCamera name={camera.name} onActivate={() => onActivate(camera.id)} />
							) : camera && camera.id === expandedId ? null : camera ? (
								<CameraCard
									key={camera.id}
									channelIndex={channelIndexById.get(camera.id)}
									covered={!!expandedId}
									layoutId={layout.id}
									camera={camera}
									baseUrl={baseUrl}
									onExpand={editable ? undefined : () => onExpand(camera.id, manual[camera.id])}
									quality={chooseQuality(defaultQuality, adaptive, false, manual[camera.id])}
									onQualityChange={(value) => {
										setManual((prev) => ({ ...prev, [camera.id]: value }));
									}}
									onFitModeChange={onFitModeChange}
									onStatusChange={onStatusChange}
									onEdit={onEdit}
								/>
							) : (
								<div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-zinc-800 text-xs text-zinc-600">
									Câmera removida
								</div>
							)}
						</div>
					);
				})}
			</ResponsiveGridLayout>
		</div>
	);
}
