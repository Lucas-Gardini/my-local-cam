import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import GridLayout, { type Layout, WidthProvider } from "react-grid-layout";
import { chooseQuality, type PlayerState } from "../lib/player";
import { GRID_MARGIN, type GridArea, rowHeightFor, rowsOf, smallTiles } from "../lib/tileSize";
import { CameraCard } from "./CameraCard";
import { PausedCamera } from "./PausedCamera";

const ResponsiveGridLayout = WidthProvider(GridLayout);
const MARGIN: [number, number] = [GRID_MARGIN, GRID_MARGIN];
/** Resizing the window goes through many sizes. Only the last one counts. */
const SETTLE = 1000;
const NONE: ReadonlySet<string> = new Set();

interface LayoutGridProps {
	layout: CameraLayout;
	cameras: CameraViewModel[];
	baseUrl: string;
	editable: boolean;
	defaultQuality: CameraQuality;
	adaptive?: boolean;
	/** SD in the tiles too small to show the difference. */
	smallInSd?: boolean;
	expandedId?: string;
	onExpand: (cameraId: string) => void;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	/** Brings a paused camera back. */
	onActivate: (cameraId: string) => Promise<void>;
	onTilesChange: (tiles: CameraLayoutTile[]) => void;
	onStatusChange?: (cameraId: string, state: PlayerState | null) => void;
	onEdit?: (cameraId: string) => void;
	onFind?: (cameraId: string) => void;
}

export function LayoutGrid({
	layout,
	cameras,
	baseUrl,
	editable,
	defaultQuality,
	adaptive = false,
	smallInSd = false,
	expandedId,
	onExpand,
	onFitModeChange,
	onActivate,
	onTilesChange,
	onStatusChange,
	onEdit,
	onFind,
}: LayoutGridProps) {
	const [containerHeight, setContainerHeight] = useState<number>(0);
	/** Null until measured, before any video opens. */
	const [settled, setSettled] = useState<GridArea | null>(null);
	const lastSmall = useRef(NONE);
	const wrapperRef = useRef<HTMLDivElement>(null);

	const empty = layout.tiles.length === 0;
	useLayoutEffect(() => {
		const el = wrapperRef.current;
		if (!el) return;
		const measure = () => {
			const { width, height } = el.getBoundingClientRect();
			setSettled({ width, height, scale: window.devicePixelRatio });
		};
		let timer: number | undefined;
		setContainerHeight(el.getBoundingClientRect().height);
		measure();
		const observer = new ResizeObserver((entries) => {
			for (const entry of entries) {
				setContainerHeight(entry.contentRect.height);
			}
			window.clearTimeout(timer);
			timer = window.setTimeout(measure, SETTLE);
		});
		observer.observe(el);
		return () => {
			window.clearTimeout(timer);
			observer.disconnect();
		};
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

	const small = useMemo(() => {
		lastSmall.current = smallInSd && settled ? smallTiles(layout, settled, lastSmall.current) : NONE;
		return lastSmall.current;
	}, [layout, settled, smallInSd]);

	const maxRows = rowsOf(layout);
	const computedRowHeight =
		containerHeight > 0 && maxRows > 0
			? rowHeightFor(containerHeight, maxRows, editable ? 32 : 24)
			: layout.rowHeight;

	/** Without a quality, the tile goes back to following the settings. */
	function chooseTileQuality(tileId: string, quality?: CameraQuality) {
		onTilesChange(
			layout.tiles.map((tile) => {
				if (tile.id !== tileId) return tile;
				const { quality: _previous, ...rest } = tile;
				return quality ? { ...rest, quality } : rest;
			}),
		);
	}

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
			{settled && <ResponsiveGridLayout
				className="layout"
				layout={gridItems}
				cols={layout.columns}
				rowHeight={computedRowHeight}
				margin={MARGIN}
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
									onExpand={editable ? undefined : () => onExpand(camera.id)}
									quality={chooseQuality(defaultQuality, adaptive, false, tile.quality, small.has(tile.id))}
									onQualityChange={(value) => chooseTileQuality(tile.id, value)}
									onQualityReset={tile.quality && (() => chooseTileQuality(tile.id))}
									onFitModeChange={onFitModeChange}
									onStatusChange={onStatusChange}
									onEdit={onEdit}
									onFind={onFind}
								/>
							) : (
								<div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-zinc-800 text-xs text-zinc-600">
									Câmera removida
								</div>
							)}
						</div>
					);
				})}
			</ResponsiveGridLayout>}
		</div>
	);
}
