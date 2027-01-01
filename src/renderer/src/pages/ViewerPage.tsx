import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import type { Orientation } from "@shared/orientation";
import type { CameraQuality } from "@shared/settings.types";
import { useEffect, useRef, useState } from "react";
import { CameraCard } from "../components/CameraCard";
import { LayoutGrid } from "../components/LayoutGrid";
import { Recordings } from "../components/Recordings";
import { sortTilesByReadingOrder } from "../lib/layoutPresets";
import { keyboardBusy, viewerAction } from "../lib/viewerKeys";
import { chooseQuality, type PlayerState } from "../lib/player";

interface ViewerPageProps {
	adaptive?: boolean;
	smallInSd: boolean;
	onTilesChange: (tiles: CameraLayoutTile[]) => void;
	onExpandedChange?: (expanded: boolean) => void;
	layout: CameraLayout;
	/** In the order of the list, for the shortcuts. */
	layoutIds: string[];
	onSelectLayout: (id: string) => void;
	/** A camera to expand, or null for the grid, asked from outside the app. */
	request: { cameraId: string | null } | null;
	onRequestDone: () => void;
	cameras: CameraViewModel[];
	baseUrl: string;
	defaultQuality: CameraQuality;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	onOrientationChange: (cameraId: string, orientation: Orientation) => Promise<void>;
	onActivate: (cameraId: string) => Promise<void>;
	onStatusChange?: (cameraId: string, state: PlayerState | null) => void;
	onEdit?: (cameraId: string) => void;
	onFind?: (cameraId: string) => void;
	/** What to offer while the layout is empty. Absent in the extra windows. */
	empty?: React.ReactNode;
}

export function ViewerPage({
	layout,
	layoutIds,
	onSelectLayout,
	request,
	onRequestDone,
	cameras,
	baseUrl,
	defaultQuality,
	adaptive = false,
	smallInSd,
	onTilesChange,
	onExpandedChange,
	onFitModeChange,
	onOrientationChange,
	onActivate,
	onStatusChange,
	onEdit,
	onFind,
	empty,
}: ViewerPageProps) {
	/** Only while expanded: the choice for the grid stays as it was. */
	const [expandedQuality, setExpandedQuality] = useState<CameraQuality>();
	const [expandedId, setExpandedId] = useState<string | null>(null);
	/** Camera whose recordings are open, over the grid or over the expanded camera. */
	const [recordingsId, setRecordingsId] = useState<string | null>(null);
	const recordingsCamera = cameras.find((camera) => camera.id === recordingsId) ?? null;
	const recordings = !!recordingsCamera;
	const closeRecordings = () => setRecordingsId(null);
	/** Where the keyboard was, to go back there. */
	const opener = useRef<Element | null>(null);
	const openRecordings = (id: string) => {
		opener.current = document.activeElement;
		setRecordingsId(id);
	};
	useEffect(() => {
		if (recordings || !(opener.current instanceof HTMLElement)) return;
		opener.current.focus();
		opener.current = null;
	}, [recordings]);

	useEffect(() => {
		function handleKeydown(event: KeyboardEvent) {
			if (recordings) {
				if (event.key === "Escape") setRecordingsId(null);
				return;
			}
			if (event.key === "Escape") setExpandedId(null);
			const registered = new Set(cameras.filter((camera) => camera.enabled).map((camera) => camera.id));
			const action = viewerAction(event, {
				cameras: sortTilesByReadingOrder(layout.tiles)
					.map((tile) => tile.cameraId)
					.filter((id) => registered.has(id)),
				expanded: expandedId,
				layouts: layoutIds,
				blocked: event.defaultPrevented || keyboardBusy(),
			});
			if (!action) return;
			event.preventDefault();
			if ("layout" in action) onSelectLayout(action.layout);
			else if (action.camera !== expandedId) {
				setExpandedQuality(undefined);
				setExpandedId(action.camera);
			}
		}
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	}, [cameras, layout.tiles, layoutIds, expandedId, onSelectLayout, recordings]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: they belong to what was open
	useEffect(() => setRecordingsId(null), [expandedId, layout.id]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: another layout goes back to its grid
	useEffect(() => setExpandedId(null), [layout.id]);

	// After the one above, which would close it again.
	useEffect(() => {
		if (!request) return;
		setExpandedQuality(undefined);
		setRecordingsId(null);
		setExpandedId(request.cameraId);
		onRequestDone();
	}, [request, onRequestDone]);

	const expandedIndex = cameras.findIndex((camera) => camera.id === expandedId && camera.enabled);
	const expandedCamera = expandedIndex >= 0 ? cameras[expandedIndex] : null;

	const expandedTile = layout.tiles.find((tile) => tile.cameraId === expandedCamera?.id);

	useEffect(() => {
		onExpandedChange?.(!!expandedCamera || recordings);
	}, [onExpandedChange, expandedCamera, recordings]);
	useEffect(() => () => onExpandedChange?.(false), [onExpandedChange]);

	if (empty && !layout.tiles.length && !expandedCamera) return <div className="h-full p-1.5">{empty}</div>;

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
				covered={recordings}
				onRecordings={openRecordings}
				smallInSd={smallInSd}
				onExpand={(id) => {
					setExpandedQuality(undefined);
					setExpandedId(id);
				}}
				onFitModeChange={onFitModeChange}
				onActivate={onActivate}
				onTilesChange={onTilesChange}
				onStatusChange={onStatusChange}
				onEdit={onEdit}
				onFind={onFind}
			/>

			{expandedCamera && (
				<div className="fixed inset-0 z-50 bg-black">
					<CameraCard
						// A new card for each camera, so the previous stream is closed.
						key={expandedCamera.id}
						camera={expandedCamera}
						channelIndex={expandedIndex + 1}
						baseUrl={baseUrl}
						onExpand={() => setExpandedId(null)}
						quality={chooseQuality(defaultQuality, adaptive, true, expandedQuality ?? expandedTile?.quality)}
						onQualityChange={setExpandedQuality}
						onFitModeChange={onFitModeChange}
						onOrientationChange={onOrientationChange}
						onStatusChange={onStatusChange}
						onEdit={onEdit}
						onFind={onFind}
						onRecordings={() => openRecordings(expandedCamera.id)}
						covered={recordings}
						fullscreen
					/>
				</div>
			)}
			{recordingsCamera && (
				<Recordings key={recordingsCamera.id} camera={recordingsCamera} baseUrl={baseUrl} onClose={closeRecordings} />
			)}
		</div>
	);
}
