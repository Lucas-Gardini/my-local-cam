import { t } from "@shared/i18n";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { type KeyboardEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import GridLayout, { type Layout, WidthProvider } from "react-grid-layout";
import { chooseQuality, type PlayerState } from "../lib/player";
import { changeTile } from "../lib/tileKeys";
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
	/** Something else is over the grid. */
	covered?: boolean;
	onRecordings?: (cameraId: string) => void;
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
	covered = false,
	onRecordings,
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
	const [moved, setMoved] = useState("");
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

	const describePlace = ({ x, y, width, height }: CameraLayoutTile) =>
		t("coluna {0}, linha {1}, largura {2}, altura {3}", x + 1, y + 1, width, height);
	function handleKey(event: KeyboardEvent<HTMLElement>, tile: CameraLayoutTile, name: string) {
		// The keys of the buttons inside belong to them.
		if (event.target !== event.currentTarget || event.ctrlKey || event.altKey || event.metaKey) return;
		if (!event.key.startsWith("Arrow")) return;
		event.preventDefault();
		const tiles = changeTile(layout.tiles, layout.columns, tile.id, event.key, event.shiftKey);
		if (tiles) onTilesChange(tiles);
		const now = tiles?.find(({ id }) => id === tile.id);
		setMoved(now ? `${name}: ${describePlace(now)}` : t("{0}: já está no limite", name));
	}

	if (layout.tiles.length === 0) {
		return (
			<div className="flex h-full items-center justify-center rounded-xl border border-dashed border-zinc-800 text-sm text-zinc-400">
				{t("Nenhuma câmera neste layout ainda.")}
			</div>
		);
	}

	return (
		<div ref={wrapperRef} className="h-full w-full">
			{editable && (
				<span role="status" className="sr-only">
					{moved}
				</span>
			)}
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
					const name = camera?.name ?? t("Câmera removida");
					return (
						<div
							key={tile.id}
							className="layout-tile overflow-hidden"
							{...(editable && {
								tabIndex: 0,
								role: "group",
								"aria-roledescription": "quadro",
								"aria-label": t("{0}, {1}. Setas movem, Shift com setas redimensiona.", name, describePlace(tile)),
								onKeyDown: (event: KeyboardEvent<HTMLElement>) => handleKey(event, tile, name),
							})}
						>
							{camera && !camera.enabled ? (
								<PausedCamera name={camera.name} onActivate={() => onActivate(camera.id)} />
							) : camera && camera.id === expandedId ? null : camera ? (
								<CameraCard
									key={camera.id}
									channelIndex={channelIndexById.get(camera.id)}
									covered={!!expandedId || covered}
									layoutId={layout.id}
									camera={camera}
									baseUrl={baseUrl}
									onRecordings={onRecordings && (() => onRecordings(camera.id))}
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
								<div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-zinc-800 text-xs text-zinc-400">
									{t("Câmera removida")}
								</div>
							)}
						</div>
					);
				})}
			</ResponsiveGridLayout>}
		</div>
	);
}
