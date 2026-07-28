import { useEffect, useState } from "react";
import { LockScreen } from "./components/LockScreen";
import { TopBar } from "./components/TopBar";
import { CamerasPage } from "./pages/CamerasPage";
import { LayoutEditorPage } from "./pages/LayoutEditorPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ViewerPage } from "./pages/ViewerPage";
import { useCameras } from "./stores/cameraStore";
import { useLayouts } from "./stores/layoutStore";
import { useSettings } from "./stores/settingsStore";

type Page = "viewer" | "cameras" | "editor" | "settings";

function toggleFullscreen() {
	if (document.fullscreenElement) {
		void document.exitFullscreen();
	} else {
		void document.documentElement.requestFullscreen();
	}
}

export default function App() {
	const [page, setPage] = useState<Page>("viewer");
	const [baseUrl, setBaseUrl] = useState<string | null>(null);
	const [unlocked, setUnlocked] = useState(false);
	const [lockRequired, setLockRequired] = useState<boolean | null>(null);
	const camerasState = useCameras();
	const layoutsState = useLayouts();
	const settingsState = useSettings();

	useEffect(() => {
		void window.myLocalCam.bridge.getBaseUrl().then(setBaseUrl);
	}, []);

	useEffect(() => {
		if (!settingsState.loading && lockRequired === null) {
			// Fail closed: if settings failed to load, we can't confirm there's no
			// unlock password, so act as if there might be one rather than silently
			// opening the app.
			setLockRequired(settingsState.error ? true : (settingsState.preferences?.hasUnlockPassword ?? false));
		}
	}, [settingsState.loading, settingsState.preferences, settingsState.error, lockRequired]);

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

	if (!baseUrl || layoutsState.loading || settingsState.loading || lockRequired === null) {
		return (
			<div className="flex h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-500">
				Preparando câmeras…
			</div>
		);
	}

	if (lockRequired && !unlocked) {
		return <LockScreen onUnlock={() => setUnlocked(true)} />;
	}

	return (
		<div className="flex h-screen flex-col bg-zinc-950">
			<TopBar
				layouts={layoutsState.layouts}
				selectedLayoutId={layoutsState.selected?.id ?? null}
				onSelectLayout={(id) => void layoutsState.selectLayout(id)}
				editing={page === "editor"}
				onToggleEditing={() => setPage((current) => (current === "editor" ? "viewer" : "editor"))}
				onOpenCameras={() => setPage((current) => (current === "cameras" ? "viewer" : "cameras"))}
				onOpenSettings={() => setPage((current) => (current === "settings" ? "viewer" : "settings"))}
				onToggleFullscreen={toggleFullscreen}
			/>

			<main className="flex-1 overflow-auto p-3">
				{page === "viewer" && layoutsState.selected && (
					<ViewerPage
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
