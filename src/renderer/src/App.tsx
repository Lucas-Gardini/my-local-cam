import { useEffect, useState } from "react";
import { ViewerTools } from "./components/ViewerTools";
import { LockScreen } from "./components/LockScreen";
import { TopBar, type TopBarPage } from "./components/TopBar";
import { CamerasPage } from "./pages/CamerasPage";
import { LayoutEditorPage } from "./pages/LayoutEditorPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ViewerPage } from "./pages/ViewerPage";
import { useCameras } from "./stores/cameraStore";
import { useLayouts } from "./stores/layoutStore";
import { useSettings } from "./stores/settingsStore";

type Page = TopBarPage;

function toggleFullscreen() {
	if (document.fullscreenElement) {
		void document.exitFullscreen();
	} else {
		void document.documentElement.requestFullscreen();
	}
}

export default function App() {
	const [session, setSession] = useState<{ locked: boolean; auxiliary: boolean } | null>(null);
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
	return <Workspace auxiliary={session.auxiliary} />;
}
function Workspace({ auxiliary }: { auxiliary: boolean }) {
	const [expanded, setExpanded] = useState(false);
	const [page, setPage] = useState<Page>("viewer");
	const [baseUrl, setBaseUrl] = useState<string | null>(null);
	const camerasState = useCameras();
	const layoutsState = useLayouts(auxiliary);
	const settingsState = useSettings();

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
			<div className="flex h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-500">
				Preparando câmeras…
			</div>
		);
	}

	return (
		<div className="flex h-screen flex-col bg-zinc-950">
			<TopBar
				auxiliary={auxiliary}
				tools={
					<ViewerTools
						layouts={layoutsState.layouts}
						selected={layoutsState.selected?.id}
						select={layoutsState.selectLayout}
						paused={expanded || page !== "viewer"}
						auxiliary={auxiliary}
					/>
				}
				layouts={layoutsState.layouts}
				selectedLayoutId={layoutsState.selected?.id ?? null}
				onSelectLayout={(id) => void layoutsState.selectLayout(id)}
				activePage={page}
				onBack={() => setPage("viewer")}
				onToggleEditing={() => setPage((current) => (current === "editor" ? "viewer" : "editor"))}
				onOpenCameras={() => setPage((current) => (current === "cameras" ? "viewer" : "cameras"))}
				onOpenSettings={() => setPage((current) => (current === "settings" ? "viewer" : "settings"))}
				onToggleFullscreen={toggleFullscreen}
			/>

			<main className="flex-1 overflow-auto p-3">
				{page === "viewer" && layoutsState.selected && (
					<ViewerPage
						adaptive={settingsState.preferences?.adaptive}
						onExpandedChange={setExpanded}
						layout={layoutsState.selected}
						cameras={camerasState.cameras}
						baseUrl={baseUrl}
						defaultQuality={settingsState.preferences?.defaultQuality ?? "high"}
						onFitModeChange={camerasState.setFitMode}
					/>
				)}
				{page === "editor" && layoutsState.selected && (
					<LayoutEditorPage
						layoutsState={layoutsState}
						cameras={camerasState.cameras}
						baseUrl={baseUrl}
						defaultQuality={settingsState.preferences?.defaultQuality ?? "high"}
						onFitModeChange={camerasState.setFitMode}
					/>
				)}
				{page === "cameras" && <CamerasPage camerasState={camerasState} />}
				{page === "settings" && <SettingsPage settingsState={settingsState} />}
			</main>
		</div>
	);
}
