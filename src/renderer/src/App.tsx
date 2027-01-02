import { t } from "@shared/i18n";
import logo from "./assets/logo.png";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDiscardDialog } from "./components/DiscardDialog";
import { EmptyLayout } from "./components/EmptyLayout";
import { BackupNotice } from "./components/BackupNotice";
import { CaptureQuestion } from "./components/CaptureQuestion";
import { FloatingNotice } from "./components/FloatingNotice";
import { Opening } from "./components/Opening";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { PackagesNotice } from "./components/PackagesNotice";
import { RecordingNotice } from "./components/RecordingNotice";
import { ServerAway } from "./components/ServerAway";
import { ServerCopy } from "./components/ServerCopy";
import { StorageNotice } from "./components/StorageNotice";
import { Sidebar, type AppPage } from "./components/Sidebar";
import { ViewerTools } from "./components/ViewerTools";
import { LockScreen } from "./components/LockScreen";
import { TopBar } from "./components/TopBar";
import { UpdateNotice } from "./components/UpdateNotice";
import { UpdateQuestion } from "./components/UpdateQuestion";
import { useUndo } from "./components/UndoNotice";
import { addToLayout, applyLayoutPreset, detectLayoutPreset, type LayoutPreset } from "./lib/layoutPresets";
import type { SessionState } from "@shared/ipc.types";
import { type CameraSignal, cameraSignal, countSignals, trackStatus } from "./lib/cameraSignal";
import type { CameraLayoutTile } from "@shared/layout.types";
import { createStatusAnnouncer } from "./lib/statusAnnouncer";
import { adaptiveNow, type PlayerState, reconnectAll } from "./lib/player";
import { warmUpVideo } from "./lib/liveVideo";
import { alreadyOpened, type OpeningSignal, openingSignal, rememberOpening } from "./lib/opening";
import { announcePhotos, photographAllToFolder } from "./lib/photos";
import { PhotoNotice } from "./components/PhotoNotice";
import { keyboardBusy } from "./lib/viewerKeys";
import { escapeAction } from "./lib/unsaved";
import { CamerasPage } from "./pages/CamerasPage";
import { LayoutEditorPage } from "./pages/LayoutEditorPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ViewerPage } from "./pages/ViewerPage";
import { useCameras } from "./stores/cameraStore";
import { useChecks } from "./stores/checkStore";
import { useRemote } from "./stores/remoteStore";
import { useLayouts } from "./stores/layoutStore";
import { ServerContext, useServerState } from "./stores/serverStore";
import { useSettings } from "./stores/settingsStore";

function toggleFullscreen() {
	if (document.fullscreenElement) {
		void document.exitFullscreen();
	} else {
		void document.documentElement.requestFullscreen();
	}
}

function lockNow() {
	// Refused only if it is already locked.
	void window.myLocalCam.session.lock().catch(() => {});
}

export default function App() {
	const [session, setSession] = useState<SessionState | null>(null);
	const [opening, setOpening] = useState(() => !alreadyOpened());
	const [signals, setSignals] = useState<OpeningSignal[] | null>(null);
	const finishOpening = useCallback(() => {
		rememberOpening();
		setOpening(false);
	}, []);
	useEffect(() => {
		let seq = 0;
		function read() {
			const n = ++seq;
			void window.myLocalCam.session
				.state()
				.then((value) => {
					if (seq === n) setSession(value);
				})
				.catch(() => setSession(null));
		}
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "session") {
				setSession(null);
				read();
			}
		});
		read();
		return () => {
			seq++;
			off();
		};
	}, []);
	const opened = !!session;
	useEffect(() => {
		if (opened) void warmUpVideo();
	}, [opened]);
	if (!session) return null;
	if (session.locked)
		return <LockScreen
				initialWaitMs={session.unlockWaitMs}
				onUnlock={() => void window.myLocalCam.session.state().then(setSession)}
			/>;
	const covered = opening && !session.auxiliary;
	return (
		<>
			<Workspace
				auxiliary={session.auxiliary}
				weakStorage={session.weakStorage}
				opening={covered}
				onOpeningSignals={setSignals}
			/>
			{covered && <Opening signals={signals} onDone={finishOpening} />}
		</>
	);
}

function Workspace({
	auxiliary,
	weakStorage,
	opening,
	onOpeningSignals,
}: {
	auxiliary: boolean;
	weakStorage: boolean;
	/** Under the opening, which waits for the cameras of the layout. */
	opening: boolean;
	onOpeningSignals: (signals: OpeningSignal[] | null) => void;
}) {
	const [expanded, setExpanded] = useState(false);
	const [page, setPage] = useState<AppPage>("viewer");
	const [baseUrl, setBaseUrl] = useState<string | null>(null);
	const [cameraStatuses, setCameraStatuses] = useState<Record<string, PlayerState>>({});
	const camerasState = useCameras();
	const layoutsState = useLayouts(auxiliary);
	const settingsState = useSettings();
	const server = useServerState();
	const serverAway = !!server?.active && server.link !== "connected";
	const checks = useChecks(camerasState.cameras);
	const remoteWatchers = useRemote()?.devices.filter((device) => device.watching) ?? [];

	const handleStatusChange = useCallback((cameraId: string, state: PlayerState | null) => {
		setCameraStatuses((prev) => trackStatus(prev, cameraId, state));
	}, []);

	const [announce] = useState(createStatusAnnouncer);
	const [announcement, setAnnouncement] = useState("");
	const { cameras } = camerasState;
	useEffect(() => {
		const text = announce(
			cameras.flatMap(({ id, name }) =>
				cameraStatuses[id] ? [{ id, name, status: cameraStatuses[id].status }] : [],
			),
		);
		if (text) setAnnouncement(text);
	}, [announce, cameras, cameraStatuses]);

	const discard = useDiscardDialog();
	const { confirm: confirmDiscard } = discard;
	const navigate = useCallback(
		async (next: AppPage) => {
			if (next !== page && (await confirmDiscard())) setPage(next);
		},
		[page, confirmDiscard],
	);

	const [cameraToEdit, setCameraToEdit] = useState<{ id: string; find: boolean } | null>(null);
	const editCamera = async (id: string, find = false) => {
		if (!(await confirmDiscard())) return;
		setCameraToEdit({ id, find });
		setPage("cameras");
	};
	const editOpened = useCallback(() => setCameraToEdit(null), []);
	const [searchOnOpen, setSearchOnOpen] = useState(false);
	const searchStarted = useCallback(() => setSearchOnOpen(false), []);

	useEffect(() => {
		void Promise.all([window.myLocalCam.bridge.getBaseUrl(), warmUpVideo()]).then(([url]) => setBaseUrl(url));
	}, []);

	const { refresh: fetchCameras } = camerasState;
	const { refresh: fetchLayouts } = layoutsState;
	const { silentRefresh } = settingsState;
	const { layouts, selectLayout } = layoutsState;
	const layoutIds = useMemo(() => layouts.map((layout) => layout.id), [layouts]);
	// The rotation passes through every layout. Only the one chosen by hand is remembered for the monitor.
	const rotateTo = useCallback((id: string) => selectLayout(id, false), [selectLayout]);
	const openLayout = useCallback((id: string) => void selectLayout(id), [selectLayout]);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);
	const undo = useUndo(() => Promise.all([fetchCameras(), fetchLayouts()]));
	useEffect(
		() =>
			window.myLocalCam.session.onChange((kind) => {
				if (kind === "resume") reconnectAll();
				if (kind === "preferences" || kind === "restore") void silentRefresh();
				if (kind === "data" || kind === "restore") {
					void fetchCameras().catch(() => {});
					void fetchLayouts().catch(() => {});
				}
			}),
		[fetchCameras, fetchLayouts, silentRefresh],
	);
	useEffect(() => {
		document.documentElement.dataset.theme = settingsState.preferences?.theme ?? "dark";
	}, [settingsState.preferences?.theme]);

	useEffect(() => {
		const report = () =>
			void window.myLocalCam.session.watching(page === "viewer" && !document.hidden).catch(() => {});
		report();
		document.addEventListener("visibilitychange", report);
		return () => document.removeEventListener("visibilitychange", report);
	}, [page]);

	/** Asked by a shortcut or another program. */
	const [openRequest, setOpenRequest] = useState<{ cameraId: string | null } | null>(null);
	const requestDone = useCallback(() => setOpenRequest(null), []);
	const openTarget = useRef<() => Promise<void>>();
	openTarget.current = async () => {
		const target = await window.myLocalCam.session.takeTarget();
		if (!target) return;
		const { layoutId, cameraId, problems } = target;
		if (problems.length) announcePhotos({ saved: 0, failed: 0, text: problems.join(" ") });
		if ((!layoutId && !cameraId) || !(await confirmDiscard())) return;
		setPage("viewer");
		if (layoutId) await selectLayout(layoutId);
		setOpenRequest({ cameraId: cameraId ?? null });
	};
	const ready = !!baseUrl && !settingsState.loading;
	useEffect(() => {
		// Before this, there is nowhere to show a warning.
		if (auxiliary || !ready) return;
		const open = () => void openTarget.current?.().catch(() => {});
		open();
		return window.myLocalCam.session.onChange((kind) => {
			if (kind === "open") open();
		});
	}, [auxiliary, ready]);

	const known = ready && !camerasState.loading && !!layoutsState.selected;
	const { selected } = layoutsState;
	useEffect(() => {
		if (!opening) return;
		const shown = new Set(selected?.tiles.map((tile) => tile.cameraId));
		onOpeningSignals(
			known
				? cameras
						.filter(({ id, enabled }) => enabled && shown.has(id))
						.map((camera) => openingSignal(cameraStatuses[camera.id], !!camera.captureUnavailable))
				: null,
		);
	}, [opening, known, selected, cameras, cameraStatuses, onOpeningSignals]);

	const canLock = !!settingsState.preferences?.hasUnlockPassword;
	useEffect(() => {
		function handleKeydown(event: KeyboardEvent) {
			if (canLock && event.ctrlKey && event.shiftKey && !event.altKey && event.code === "KeyL") {
				event.preventDefault();
				lockNow();
			}
			if (event.key === "F11") {
				event.preventDefault();
				toggleFullscreen();
			}
			if (event.key === "?" && !event.repeat && !keyboardBusy()) {
				event.preventDefault();
				setShortcutsOpen(true);
			}
			if (event.key === "Escape") {
				const focused = document.activeElement;
				const action = escapeAction({
					focused,
					dialogOpen: !!document.querySelector("dialog[open]"),
					handled: event.defaultPrevented,
				});
				if (action === "blur") (focused as HTMLElement).blur();
				if (action === "leave") void navigate("viewer");
			}
		}
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	}, [navigate, canLock]);

	if (!baseUrl || !ready) {
		return (
			<div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#050506] text-zinc-400">
				<img src={logo} alt="" className="h-12 w-12" />
				<span className="font-mono text-xs uppercase tracking-[0.14em]">
					{t("MyLocalCam · Preparando câmeras…")}
				</span>
			</div>
		);
	}

	const signals: Record<string, CameraSignal> = Object.fromEntries(
		camerasState.cameras.map((camera) => [
			camera.id,
			cameraSignal(cameraStatuses[camera.id], checks.resultOf(camera), camera.enabled),
		]),
	);
	const count = countSignals(Object.values(signals));
	const adaptive = adaptiveNow(settingsState.preferences);
	const activePreset = layoutsState.selected
		? detectLayoutPreset(layoutsState.selected.tiles, layoutsState.selected.columns)
		: null;

	function handleSelectPreset(preset: LayoutPreset) {
		if (!layoutsState.selected) return;
		const arranged = applyLayoutPreset(layoutsState.selected.tiles, preset);
		void layoutsState.saveLayout({
			...layoutsState.selected,
			columns: arranged.columns,
			tiles: arranged.tiles,
		});
	}

	function saveTiles(tiles: CameraLayoutTile[]) {
		if (layoutsState.selected) void layoutsState.saveLayout({ ...layoutsState.selected, tiles });
	}

	/** Starts from what is stored: the list on screen may still be on its way after a registration. */
	async function showCameras(ids: string[], newLayout?: string) {
		const { create, getSelected, select } = window.myLocalCam.layouts;
		const layout = newLayout ? await create({ name: newLayout }) : await getSelected();
		if (layout) await layoutsState.saveLayout(addToLayout(layout, ids));
		if (layout && newLayout) await select(layout.id);
		await fetchLayouts();
	}

	async function handleCreateLayout(name: string) {
		const created = await layoutsState.createLayout(name);
		await layoutsState.selectLayout(created.id);
	}

	return (
		<ServerContext.Provider value={server}>
		<div className="flex h-screen bg-[#050506] text-zinc-100">
			<Sidebar
				activePage={page}
				auxiliary={auxiliary}
				count={count}
				onNavigate={(next) => void navigate(next)}
				remoteWatchers={remoteWatchers}
			/>

			<div className="flex min-w-0 flex-1 flex-col">
				<TopBar
					auxiliary={auxiliary}
					activePage={page}
					server={server}
					onOpenSettings={auxiliary ? undefined : () => void navigate("settings")}
					lightened={page === "viewer" && adaptive && settingsState.preferences?.adaptive === "auto"}
					tools={
						<ViewerTools
							layouts={layoutsState.layouts}
							selected={layoutsState.selected?.id}
							select={rotateTo}
							paused={expanded || page !== "viewer"}
							auxiliary={auxiliary}
							cameras={camerasState.cameras}
							cameraStatuses={cameraStatuses}
						/>
					}
					layouts={layoutsState.layouts}
					selectedLayoutId={layoutsState.selected?.id ?? null}
					activePreset={activePreset}
					onSelectLayout={(id) => void layoutsState.selectLayout(id)}
					onCreateLayout={handleCreateLayout}
					onSelectPreset={handleSelectPreset}
					onToggleEditing={() =>
						void navigate(page === "editor" ? "viewer" : "editor")
					}
					onToggleFullscreen={toggleFullscreen}
					onPhotographAll={
						page === "viewer"
							? () =>
									void photographAllToFolder().catch(() =>
										announcePhotos({ saved: 0, failed: 1 }),
									)
							: undefined
					}
					onLock={canLock ? lockNow : undefined}
				/>

				{!auxiliary && page !== "settings" && <UpdateNotice />}
				{!auxiliary && <ServerCopy server={server} />}
				{!auxiliary && weakStorage && <StorageNotice />}
				{!auxiliary && page !== "settings" && (
					<>
						{server?.active && settingsState.preferences?.updateCheckAnswered && settingsState.preferences.updateCheck && (
							<PackagesNotice server={server} onOpenSettings={() => void navigate("settings")} />
						)}
						<BackupNotice onOpenSettings={() => void navigate("settings")} />
						<RecordingNotice connected={!!server?.active && !serverAway} onOpenSettings={() => void navigate("settings")} />
						<FloatingNotice onOpenSettings={() => void navigate("settings")} />
					</>
				)}

				<div className="relative flex min-h-0 flex-1 flex-col">
				{serverAway && page !== "settings" && (
					<ServerAway server={server} onOpenSettings={auxiliary ? undefined : () => void navigate("settings")} />
				)}
				{/* Still there under the notice: what was being typed is not lost. */}
				<main {...(serverAway && page !== "settings" && { inert: "" })} className="min-h-0 flex-1 overflow-y-auto bg-[#050506]">
					{page === "viewer" && layoutsState.selected && (
						<ViewerPage
							adaptive={adaptive}
							smallInSd={settingsState.preferences?.smallTilesInSd ?? true}
							onTilesChange={saveTiles}
							onExpandedChange={setExpanded}
							layout={layoutsState.selected}
							layoutIds={layoutIds}
							request={openRequest}
							onRequestDone={requestDone}
							onSelectLayout={openLayout}
							cameras={camerasState.cameras}
							baseUrl={baseUrl}
							defaultQuality={settingsState.preferences?.defaultQuality ?? "high"}
							onFitModeChange={camerasState.setFitMode}
							onOrientationChange={camerasState.setOrientation}
							onActivate={camerasState.activate}
							onStatusChange={handleStatusChange}
							onEdit={auxiliary ? undefined : (id) => void editCamera(id)}
							onFind={auxiliary ? undefined : (id) => void editCamera(id, true)}
							empty={
								auxiliary || camerasState.loading ? undefined : (
									<EmptyLayout
										cameraCount={camerasState.cameras.length}
										onSearch={() => {
											setSearchOnOpen(true);
											setPage("cameras");
										}}
										onAddManually={() => setPage("cameras")}
										onAddAll={() => showCameras(camerasState.cameras.map((camera) => camera.id))}
									/>
								)
							}
						/>
					)}
					{page === "editor" && layoutsState.selected && (
						<LayoutEditorPage
							layoutsState={layoutsState}
							cameras={camerasState.cameras}
							signals={signals}
							onRemoved={undo.offer}
							baseUrl={baseUrl}
							defaultQuality={settingsState.preferences?.defaultQuality ?? "high"}
							onFitModeChange={camerasState.setFitMode}
							onActivate={camerasState.activate}
							onStatusChange={handleStatusChange}
							onDone={() => void navigate("viewer")}
						/>
					)}
					{page === "cameras" && (
						<CamerasPage
							camerasState={camerasState}
							signals={signals}
							count={count}
							checks={checks}
							confirmDiscard={confirmDiscard}
							cameraToEdit={cameraToEdit}
							onEditOpened={editOpened}
							searchOnOpen={searchOnOpen}
							onSearchStarted={searchStarted}
							layoutName={layoutsState.selected?.name ?? ""}
							onShow={showCameras}
							onRemoved={undo.offer}
						/>
					)}
					{page === "settings" && (
						<SettingsPage settingsState={settingsState} layouts={layouts} onShowShortcuts={() => setShortcutsOpen(true)} />
					)}
				</main>
				</div>
			</div>
			{!auxiliary && !opening && settingsState.preferences && !settingsState.preferences.updateCheckAnswered && (
				<UpdateQuestion onAnswer={(updateCheck) => settingsState.updatePreferences({ updateCheck })} />
			)}
			{!auxiliary &&
				!opening &&
				settingsState.preferences?.updateCheckAnswered &&
				settingsState.preferences.captureHideable &&
				!settingsState.preferences.captureAnswered && (
					<CaptureQuestion
						onAnswer={(hide) => settingsState.updatePreferences({ hideFromCapture: { main: hide, floating: hide } })}
					/>
				)}
			{shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
			{discard.element}
			{undo.element}
			<PhotoNotice />
			<span role="status" className="sr-only">
				{announcement}
			</span>
		</div>
		</ServerContext.Provider>
	);
}
