import { t } from "@shared/i18n";
import { spawn } from "node:child_process";
import { guarded, isTrusted, isLocked, lock, unlock } from "./ipc/guard";
import { startOfflineAlerts } from "./alerts";
import { stopCameraOperations } from "./cameras/devices";
import { notify } from "./ipc/windowHandlers";
import { app, session, powerMonitor, powerSaveBlocker, dialog, safeStorage, BrowserWindow } from "electron";
import { deleteLegacyGo2rtcConfig } from "./bridge/go2rtcConfig";
import { go2rtcService } from "./bridge/go2rtcService";
import { invalidateCameraSources, listResolvedCameras } from "./cameras/cameraRepository";
import { createMainWindow } from "./createWindow";
import { gpuMonitor } from "./gpuMonitor";
import { registerFloatingCamera } from "./floating";
import type { FloatingCamera } from "./floating/floatingCamera";
import { shouldLockIdle } from "./idleLock";
import { createLinuxScreenLock } from "./linuxScreenLock";
import { createSessionLock } from "./sessionLock";
import { registerRemoteAccess, type RemoteAccess } from "./remote";
import { registerIpcHandlers } from "./ipc";
import { registerMicrophone } from "./ipc/talkback";
import { registerTalkbackStreams } from "./ipc/talkbackStreams";
import { restartBridge } from "./ipc/bridgeHandlers";
import { ensureDefaultLayout } from "./ipc/layoutHandlers";
import { learnDevices } from "./ipc/cameraHandlers";
import { registerWindowHandlers } from "./ipc/windowHandlers";
import { applicationStore } from "./storage/applicationStore";
import { prepareVault } from "./storage/vault";
import { applyLanguage, getPreferences, syncAutostart } from "./settings/settingsService";
import { shouldStayAwake, shouldStayOn } from "./stayAwake";
import { registerPhotos } from "./photos";
import { registerAutoBackup } from "./backup";
import { startCameraHistory } from "./history";
import { electronHost } from "./electronHost";
import { provideHost } from "./host";
import { bridgeOutput, flushLog, logError, startLog } from "./log";
import { registerLog } from "./log/page";
import { registerClips, stopClip } from "./clips";
import { closeRecordings, registerRecordings } from "./recordings";
import { askToOpen, registerOpening } from "./opening";
import { newestKnown, registerUpdates } from "./updates";
import { createResume } from "./resume";
import { serveCommands } from "./ipc/guard";
import { registerServerMode, serverMode } from "./serverMode";
import { SERVER_CHANNELS } from "./serverMode/places";
import { tunnelHeaders } from "./serverMode/tunnel";
import { registerDownloads, stopDownload } from "./downloads";
import { x11Relaunch } from "./x11Relaunch";

let mainWindow: BrowserWindow | null = null;
let floating: FloatingCamera | null = null;
let remote: RemoteAccess | null = null;
let stopAlerts: (() => void) | null = null;
let history: ReturnType<typeof startCameraHistory> | null = null;
let quitting = false;

const sessionLock = createSessionLock({
	isLocked,
	hasPassword: () => !!applicationStore.getSettings().unlockPasswordHash,
	withSystem: () => !!applicationStore.getSettings().lockWithSystem,
	lock,
	conceal() {
		floating?.hide();
		remote?.sweep();
		void stopClip();
		void closeRecordings();
		history?.closeAll();
		notify("session");
		// Also stops a PTZ movement, which the page can no longer do.
		invalidateCameraSources();
		void go2rtcService.stop();
		// This computer leaves, and the server goes on recording.
		void stopDownload();
		void serverMode.disconnect();
	},
});
/** Windows showing Ao vivo right now. */
const watching = new Set<number>();
function createHold(type: "prevent-display-sleep" | "prevent-app-suspension") {
	let id: number | null = null;
	return (on: boolean) => {
		if (on && id === null) id = powerSaveBlocker.start(type);
		else if (!on && id !== null) {
			powerSaveBlocker.stop(id);
			id = null;
		}
	};
}
const holdScreen = createHold("prevent-display-sleep");
const holdComputer = createHold("prevent-app-suspension");
function updateHolds() {
	holdScreen(
		!quitting &&
			shouldStayAwake(getPreferences().panel, { watching: watching.size > 0, locked: isLocked(), now: new Date() }),
	);
	holdComputer(
		!quitting &&
			!!remote &&
			shouldStayOn(remote.keepAwake(), { watching: remote.watching(), onBattery: powerMonitor.isOnBatteryPower() }),
	);
}

const linuxScreenLock =
	process.platform === "linux" ? createLinuxScreenLock({ locked: sessionLock.systemLocked }) : null;

async function bootstrap(): Promise<void> {
	await deleteLegacyGo2rtcConfig();
	provideHost(electronHost());
	prepareVault(safeStorage);
	applyLanguage();
	try {
		applicationStore.initialize();
	} catch {
		dialog.showErrorBox(
			t("Não foi possível proteger as conexões"),
			t("Uma ou mais câmeras salvas não puderam ser descriptografadas. Nenhum dado foi alterado e o bridge de mídia não será iniciado. O MyLocalCam será encerrado."),
		);
		app.quit();
		return;
	}

	startLog();
	registerLog();
	go2rtcService.onTrouble = bridgeOutput;
	if (!applicationStore.getSettings().unlockPasswordHash) unlock();
	registerIpcHandlers();
	registerMicrophone(session.defaultSession);
	registerTalkbackStreams();
	const lockIfIdle = () => {
		if (quitting || isLocked()) return;
		const { idleMinutes, unlockPasswordHash } = applicationStore.getSettings();
		if (
			shouldLockIdle({
				idleMinutes,
				hasPassword: !!unlockPasswordHash,
				idleSeconds: powerMonitor.getSystemIdleTime(),
				watching: !!floating?.visible() || !!remote?.watching(),
			})
		)
			sessionLock.lockNow();
	};
	setInterval(() => {
		lockIfIdle();
		updateHolds();
		if (!quitting) linuxScreenLock?.set(!!applicationStore.getSettings().lockWithSystem);
	}, 2000).unref();
	// Never emitted on Linux.
	powerMonitor.on("lock-screen", sessionLock.systemLocked);
	guarded.handle("session:lock", () => sessionLock.lockNow());
	powerMonitor.on("resume", () => history?.resumed());
	powerMonitor.on(
		"resume",
		createResume({
			lockIfIdle,
			isLocked: () => quitting || isLocked(),
			async restartBridge() {
				if (!serverMode.active()) return restartBridge();
				await serverMode.disconnect();
				serverMode.connect();
			},
			reconnect: () => notify("resume"),
		}),
	);
	// The file renderer has an opaque origin. Restrict the exception to our own media sockets.
	session.defaultSession.webRequest.onBeforeSendHeaders(
		{ urls: ["ws://127.0.0.1:1984/*", "http://127.0.0.1:1984/*"] },
		(request, done) => {
			const own = !isLocked() && !!request.webContents && isTrusted(request.webContents);
			const { pathname } = new URL(request.url);
			// The recordings of the server, through the tunnel.
			if (own && serverMode.active() && request.resourceType === "media" && pathname === "/gravacao") {
				done({ requestHeaders: { ...request.requestHeaders, ...tunnelHeaders } });
				return;
			}
			if (!own || request.resourceType !== "webSocket" || pathname !== "/api/ws") {
				done({ cancel: true });
				return;
			}
			done({ requestHeaders: { ...request.requestHeaders, Origin: "http://127.0.0.1:1984" } });
		},
	);
	session.defaultSession.on("will-download", downloadOptions);
	function downloadOptions(event: Electron.Event, item: Electron.DownloadItem) {
		if (isLocked() || item.getMimeType() !== "image/png") {
			event.preventDefault();
			return;
		}
		item.setSaveDialogOptions({ title: t("Salvar captura"), filters: [{ name: "PNG", extensions: ["png"] }] });
	}
	try {
		syncAutostart();
	} catch {
		logError("início automático", "não foi possível atualizar");
	}
	await gpuMonitor.prepare();
	ensureDefaultLayout();
	const { layoutId, fullscreen } = getPreferences().panel;
	// The layouts of the server are still on their way. One that is gone gives place to the first.
	if (serverMode.active() && layoutId) applicationStore.setSelectedLayoutId(layoutId);
	else if (layoutId !== applicationStore.getSelectedLayoutId() && applicationStore.getLayouts().some(({ id }) => id === layoutId))
		applicationStore.setSelectedLayoutId(layoutId);

	try {
		if (serverMode.active()) serverMode.connect();
		else if (!isLocked()) await go2rtcService.start(listResolvedCameras());
	} catch (error) {
		logError("go2rtc", error);
	}

	if (!isLocked() && !serverMode.active()) learnDevices();

	history = startCameraHistory();
	registerAutoBackup();
	const bounds = applicationStore.getWindowBounds();
	mainWindow = createMainWindow(bounds, fullscreen);
	registerWindowHandlers(mainWindow, (id, on) => {
		if (on) watching.add(id);
		else watching.delete(id);
		updateHolds();
	});
	registerOpening(mainWindow);
	floating = registerFloatingCamera();
	// The phones and TVs go to the server, and not to this computer.
	remote = registerRemoteAccess({ suspended: serverMode.active });
	registerPhotos();
	registerClips();
	registerRecordings();
	stopAlerts = startOfflineAlerts(() => mainWindow, serverMode.active);
	registerDownloads();
	registerServerMode({
		newest: newestKnown,
		async leave() {
			floating?.hide();
			await Promise.all([stopClip(), stopDownload(), closeRecordings()]);
			history?.closeAll();
			// Also stops a PTZ movement.
			invalidateCameraSources();
		},
		async arrive() {
			await remote?.apply();
			// Another choice of cameras and shortcuts.
			floating?.start();
			if (serverMode.active()) {
				await go2rtcService.stop();
				serverMode.connect();
			} else {
				await go2rtcService.start(listResolvedCameras()).catch((error) => logError("go2rtc", error));
				learnDevices();
			}
			for (const { webContents } of BrowserWindow.getAllWindows()) webContents.reload();
		},
	});
	serveCommands(serverMode.forward, SERVER_CHANNELS);
	registerUpdates(shutdown);

	gpuMonitor.start(
		() => applicationStore.getSettings().adaptive === "auto",
		() => notify("preferences"),
	);

	mainWindow.on("close", () => {
		if (!mainWindow) return;
		const { x, y, width, height } = mainWindow.getBounds();
		applicationStore.setWindowBounds({
			x,
			y,
			width,
			height,
			maximized: mainWindow.isMaximized(),
		});
	});

	mainWindow.on("closed", () => {
		mainWindow = null;
		floating?.dispose();
	});
}

async function shutdown(): Promise<void> {
	if (quitting) return;
	quitting = true;
	updateHolds();
	gpuMonitor.stop();
	stopAlerts?.();
	history?.dispose();
	linuxScreenLock?.set(false);
	floating?.dispose();
	lock();
	await remote?.dispose();
	// The clip still has to write its index.
	await Promise.all([stopClip(), stopDownload(), closeRecordings()]);
	await stopCameraOperations();
	await Promise.all([go2rtcService.stop(), serverMode.disconnect()]);
	flushLog();
}

const again = x11Relaunch(process.env, [process.execPath, ...process.argv.slice(1)]);
if (again) {
	spawn(again.command, again.args, { env: again.env, detached: true, stdio: "inherit" }).unref();
	process.exit(0);
}

// The same as in electron-builder.yml. Windows shows no notification without it.
// Development needs its own: with the same one, a shortcut to the bare electron.exe
// takes the place of the installed app in the Windows search.
if (process.platform === "win32")
	app.setAppUserModelId(app.isPackaged ? "com.mylocalcam.desktop" : "com.mylocalcam.desktop.dev");

if (!app.requestSingleInstanceLock({ argv: process.argv })) app.quit();
else {
	askToOpen(process.argv);
	app.on("second-instance", (_event, _argv, _folder, data) => {
		mainWindow?.restore();
		mainWindow?.focus();
		askToOpen((data as { argv?: unknown } | undefined)?.argv);
	});
	app.whenReady().then(bootstrap);
}

app.on("window-all-closed", () => {
	void shutdown().finally(() => app.quit());
});

app.on("before-quit", (event) => {
	if (quitting) return;
	event.preventDefault();
	void shutdown().finally(() => app.quit());
});
