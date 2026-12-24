import logo from "./assets/logo.png";
import { useCallback, useEffect, useState } from "react";
import { FloatingNotice } from "./components/FloatingNotice";
import { StorageNotice } from "./components/StorageNotice";
import { Sidebar, type AppPage } from "./components/Sidebar";
import { ViewerTools } from "./components/ViewerTools";
import { LockScreen } from "./components/LockScreen";
import { TopBar } from "./components/TopBar";
import { applyLayoutPreset, detectLayoutPreset, type LayoutPreset } from "./lib/layoutPresets";
import type { SessionState } from "@shared/ipc.types";
import { adaptiveNow, type PlayerState } from "./lib/player";
import { CamerasPage } from "./pages/CamerasPage";
import { LayoutEditorPage } from "./pages/LayoutEditorPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ViewerPage } from "./pages/ViewerPage";
import { useCameras } from "./stores/cameraStore";
import { useRemote } from "./stores/remoteStore";
import { useLayouts } from "./stores/layoutStore";
import { useSettings } from "./stores/settingsStore";

function toggleFullscreen() {
	if (document.fullscreenElement) {
		void document.exitFullscreen();
	} else {
		void document.documentElement.requestFullscreen();
	}
}

export default function App() {
	const [session, setSession] = useState<SessionState | null>(null);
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
	if (!session) return null;
	if (session.locked)
		return <LockScreen onUnlock={() => void window.myLocalCam.session.state().then(setSession)} />;
	return <Workspace auxiliary={session.auxiliary} weakStorage={session.weakStorage} />;
}

function Workspace({ auxiliary, weakStorage }: { auxiliary: boolean; weakStorage: boolean }) {
	const [expanded, setExpanded] = useState(false);
	const [page, setPage] = useState<AppPage>("viewer");
	const [baseUrl, setBaseUrl] = useState<string | null>(null);
	const [cameraStatuses, setCameraStatuses] = useState<Record<string, PlayerState>>({});
	const camerasState = useCameras();
	const layoutsState = useLayouts(auxiliary);
	const settingsState = useSettings();
	const remoteWatchers = useRemote()?.devices.filter((device) => device.watching).length ?? 0;

	const handleStatusChange = useCallback((cameraId: string, state: PlayerState) => {
		setCameraStatuses((prev) => {
			const current = prev[cameraId];
			if (
				current &&
				current.status === state.status &&
				current.attempts === state.attempts &&
				current.resolution === state.resolution &&
				current.lastFailure === state.lastFailure
			) {
				return prev;
			}
			return { ...prev, [cameraId]: state };
		});
	}, []);

	useEffect(() => {
		void window.myLocalCam.bridge.getBaseUrl().then(setBaseUrl);
	}, []);

	const { refresh: fetchCameras } = camerasState;
	const { refresh: fetchLayouts } = layoutsState;
	const { silentRefresh } = settingsState;
	useEffect(
		() =>
			window.myLocalCam.session.onChange((kind) => {
				if (kind === "preferences" || kind === "restore") void silentRefresh();
				if (kind === "data" || kind === "restore") {
					void fetchCameras();
					void fetchLayouts();
				}
			}),
		[fetchCameras, fetchLayouts, silentRefresh],
	);
	useEffect(() => {
		document.documentElement.dataset.theme = settingsState.preferences?.theme ?? "dark";
	}, [settingsState.preferences?.theme]);

	useEffect(() => {
		function handleKeydown(event: KeyboardEvent) {
			if (event.key === "F11") {
				event.preventDefault();
				toggleFullscreen();
			}
			if (event.key === "Escape") {
				setPage((current) => (current === "viewer" ? current : "viewer"));
			}
		}
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	}, []);

	if (!baseUrl || settingsState.loading) {
		return (
			<div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#050506] text-zinc-500">
				<img src={logo} alt="" className="h-12 w-12" />
				<span className="font-mono text-[11px] uppercase tracking-[0.14em]">
					MyLocalCam · Preparando câmeras…
				</span>
			</div>
		);
	}

	const onlineCount = camerasState.cameras.filter(
		(camera) => cameraStatuses[camera.id]?.status === "online",
	).length;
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

	async function handleCreateLayout(name: string) {
		const created = await layoutsState.createLayout(name);
		await layoutsState.selectLayout(created.id);
	}

	return (
		<div className="flex h-screen bg-[#050506] text-zinc-100">
			<Sidebar
				activePage={page}
				auxiliary={auxiliary}
				onlineCount={onlineCount}
				totalCount={camerasState.cameras.length}
				onNavigate={setPage}
				remoteWatchers={remoteWatchers}
			/>

			<div className="flex min-w-0 flex-1 flex-col">
				<TopBar
					auxiliary={auxiliary}
					activePage={page}
					lightened={page === "viewer" && adaptive && settingsState.preferences?.adaptive === "auto"}
					tools={
						<ViewerTools
							layouts={layoutsState.layouts}
							selected={layoutsState.selected?.id}
							select={layoutsState.selectLayout}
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
						setPage((current) => (current === "editor" ? "viewer" : "editor"))
					}
					onToggleFullscreen={toggleFullscreen}
				/>

				{!auxiliary && weakStorage && <StorageNotice />}
				{!auxiliary && page !== "settings" && (
					<FloatingNotice onOpenSettings={() => setPage("settings")} />
				)}

				<main className="min-h-0 flex-1 overflow-y-auto bg-[#050506]">
					{page === "viewer" && layoutsState.selected && (
						<ViewerPage
							adaptive={adaptive}
							onExpandedChange={setExpanded}
							layout={layoutsState.selected}
							cameras={camerasState.cameras}
							baseUrl={baseUrl}
							defaultQuality={settingsState.preferences?.defaultQuality ?? "high"}
							onFitModeChange={camerasState.setFitMode}
							onStatusChange={handleStatusChange}
						/>
					)}
					{page === "editor" && layoutsState.selected && (
						<LayoutEditorPage
							layoutsState={layoutsState}
							cameras={camerasState.cameras}
							cameraStatuses={cameraStatuses}
							baseUrl={baseUrl}
							defaultQuality={settingsState.preferences?.defaultQuality ?? "high"}
							onFitModeChange={camerasState.setFitMode}
							onStatusChange={handleStatusChange}
							onDone={() => setPage("viewer")}
						/>
					)}
					{page === "cameras" && (
						<CamerasPage camerasState={camerasState} cameraStatuses={cameraStatuses} />
					)}
					{page === "settings" && <SettingsPage settingsState={settingsState} />}
				</main>
			</div>
		</div>
	);
}
