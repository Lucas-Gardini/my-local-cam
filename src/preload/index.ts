import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC_CHANNELS, type MyLocalCamApi } from "@shared/ipc.types";

const api: MyLocalCamApi = {
	language: ipcRenderer.sendSync(IPC_CHANNELS.language),
	talkback: {
		open: (id, quality) => ipcRenderer.invoke(IPC_CHANNELS.talkbackOpen, id, quality),
		close: (stream) => ipcRenderer.invoke(IPC_CHANNELS.talkbackClose, stream),
		microphone: (active) => ipcRenderer.invoke(IPC_CHANNELS.talkbackMicrophone, active),
	},
	cameras: {
		list: () => ipcRenderer.invoke(IPC_CHANNELS.camerasList),
		importJson: (json) => ipcRenderer.invoke(IPC_CHANNELS.camerasImportJson, json),
		create: (input) => ipcRenderer.invoke(IPC_CHANNELS.camerasCreate, input),
		getEditable: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasGetEditable, id),
		update: (id, input) => ipcRenderer.invoke(IPC_CHANNELS.camerasUpdate, id, input),
		setFitMode: (id, fitMode) => ipcRenderer.invoke(IPC_CHANNELS.camerasSetFitMode, id, fitMode),
		setOrientation: (id, orientation) =>
			ipcRenderer.invoke(IPC_CHANNELS.camerasSetOrientation, id, orientation),
		reorder: (ids) => ipcRenderer.invoke(IPC_CHANNELS.camerasReorder, ids),
		setEnabled: (id, enabled) => ipcRenderer.invoke(IPC_CHANNELS.camerasSetEnabled, id, enabled),
		remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasRemove, id),
		restore: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasRestore, id),
		check: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasCheck, id),
		test: (input, id) => ipcRenderer.invoke(IPC_CHANNELS.camerasTest, input, id),
		usbCaptureStatus: (forceRefresh) =>
			ipcRenderer.invoke(IPC_CHANNELS.camerasUsbCaptureStatus, forceRefresh),
		dvrChannels: (input) => ipcRenderer.invoke(IPC_CHANNELS.camerasDvrChannels, input),
		testChannel: (input) => ipcRenderer.invoke(IPC_CHANNELS.camerasTestChannel, input),
		sync: () => ipcRenderer.invoke(IPC_CHANNELS.camerasSync),
		discover: () => ipcRenderer.invoke(IPC_CHANNELS.camerasDiscover),
		cancelDiscovery: () => ipcRenderer.invoke(IPC_CHANNELS.camerasCancelDiscovery),
		findAgain: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasFindAgain, id),
		confirmMove: (id, to) => ipcRenderer.invoke(IPC_CHANNELS.camerasConfirmMove, id, to),
		ptzCapabilities: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasPtzCapabilities, id),
		ptz: (id, move) => ipcRenderer.invoke(IPC_CHANNELS.camerasPtz, id, move),
		ptzPositions: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasPtzPositions, id),
		ptzGoTo: (id, token) => ipcRenderer.invoke(IPC_CHANNELS.camerasPtzGoTo, id, token),
		ptzSavePosition: (id, name, replace) =>
			ipcRenderer.invoke(IPC_CHANNELS.camerasPtzSavePosition, id, name, replace),
		reconnect: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasReconnect, id),
	},

	layouts: {
		list: () => ipcRenderer.invoke(IPC_CHANNELS.layoutsList),
		getSelected: () => ipcRenderer.invoke(IPC_CHANNELS.layoutsGetSelected),
		create: (input) => ipcRenderer.invoke(IPC_CHANNELS.layoutsCreate, input),
		update: (layout) => ipcRenderer.invoke(IPC_CHANNELS.layoutsUpdate, layout),
		remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsRemove, id),
		restore: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsRestore, id),
		select: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsSelect, id),
		duplicate: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsDuplicate, id),
	},

	bridge: {
		getBaseUrl: () => ipcRenderer.invoke(IPC_CHANNELS.bridgeGetBaseUrl),
		restart: () => ipcRenderer.invoke(IPC_CHANNELS.bridgeRestart),
		getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.bridgeGetStatus),
	},

	settings: {
		export: (password) => ipcRenderer.invoke(IPC_CHANNELS.settingsExport, password),
		import: (password) => ipcRenderer.invoke(IPC_CHANNELS.settingsImport, password),
		getPreferences: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetPreferences),
		updatePreferences: (input) => ipcRenderer.invoke(IPC_CHANNELS.settingsUpdatePreferences, input),
		setUnlockPassword: (password, current) =>
			ipcRenderer.invoke(IPC_CHANNELS.settingsSetUnlockPassword, password, current),
		verifyUnlockPassword: (password) =>
			ipcRenderer.invoke(IPC_CHANNELS.settingsVerifyUnlockPassword, password),
	},

	floating: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.floatingState),
		update: (input) => ipcRenderer.invoke(IPC_CHANNELS.floatingUpdate, input),
		adjust: (on) => ipcRenderer.invoke(IPC_CHANNELS.floatingAdjust, on),
		nudge: (x, y, resize) => ipcRenderer.invoke(IPC_CHANNELS.floatingNudge, x, y, resize),
	},

	remote: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.remoteState),
		update: (input) => ipcRenderer.invoke(IPC_CHANNELS.remoteUpdate, input),
		rename: (name) => ipcRenderer.invoke(IPC_CHANNELS.remoteRename, name),
		pair: () => ipcRenderer.invoke(IPC_CHANNELS.remotePair),
		revoke: (deviceId) => ipcRenderer.invoke(IPC_CHANNELS.remoteRevoke, deviceId),
		changeDevice: (deviceId, input) => ipcRenderer.invoke(IPC_CHANNELS.remoteChangeDevice, deviceId, input),
	},

	server: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.serverState),
		pair: (code) => ipcRenderer.invoke(IPC_CHANNELS.serverPair, code),
		use: (server) => ipcRenderer.invoke(IPC_CHANNELS.serverUse, server),
		move: (address) => ipcRenderer.invoke(IPC_CHANNELS.serverMove, address),
		forget: () => ipcRenderer.invoke(IPC_CHANNELS.serverForget),
		copy: () => ipcRenderer.invoke(IPC_CHANNELS.serverCopy),
		upgrade: () => ipcRenderer.invoke(IPC_CHANNELS.serverUpgrade),
		computers: () => ipcRenderer.invoke(IPC_CHANNELS.computersList),
		pairComputer: () => ipcRenderer.invoke(IPC_CHANNELS.computersPair),
		removeComputer: (id) => ipcRenderer.invoke(IPC_CHANNELS.computersRemove, id),
		recording: () => ipcRenderer.invoke(IPC_CHANNELS.recordingSummary),
		places: () => ipcRenderer.invoke(IPC_CHANNELS.recordingPlaces),
		setCamera: (id, change) => ipcRenderer.invoke(IPC_CHANNELS.recordingSetCamera, id, change),
	},
	outside: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.outsideState),
		link: (code) => ipcRenderer.invoke(IPC_CHANNELS.outsideLink, code),
		enable: (on) => ipcRenderer.invoke(IPC_CHANNELS.outsideEnable, on),
		forget: () => ipcRenderer.invoke(IPC_CHANNELS.outsideForget),
		pair: (cameraIds, permissions) => ipcRenderer.invoke(IPC_CHANNELS.outsidePair, cameraIds, permissions),
		changeDevice: (id, input) => ipcRenderer.invoke(IPC_CHANNELS.outsideChangeDevice, id, input),
		revoke: (id) => ipcRenderer.invoke(IPC_CHANNELS.outsideRevoke, id),
	},
	saved: {
		day: (cameraId, day) => ipcRenderer.invoke(IPC_CHANNELS.savedDay, cameraId, day),
		cut: (cameraId) => ipcRenderer.invoke(IPC_CHANNELS.savedCut, cameraId),
		protect: (cameraId, from, to) => ipcRenderer.invoke(IPC_CHANNELS.savedProtect, cameraId, from, to),
		unprotect: (id) => ipcRenderer.invoke(IPC_CHANNELS.savedUnprotect, id),
		download: (cameraId, day, from, to) => ipcRenderer.invoke(IPC_CHANNELS.savedDownload, cameraId, day, from, to),
		downloadState: () => ipcRenderer.invoke(IPC_CHANNELS.savedDownloadState),
		cancelDownload: () => ipcRenderer.invoke(IPC_CHANNELS.savedCancelDownload),
	},

	photos: {
		save: (cameraId, png) => ipcRenderer.invoke(IPC_CHANNELS.photosSave, cameraId, png),
		chooseFolder: () => ipcRenderer.invoke(IPC_CHANNELS.photosChooseFolder),
		forgetFolder: () => ipcRenderer.invoke(IPC_CHANNELS.photosForgetFolder),
		openFolder: () => ipcRenderer.invoke(IPC_CHANNELS.photosOpenFolder),
	},

	clips: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.clipsState),
		start: (cameraId, quality) => ipcRenderer.invoke(IPC_CHANNELS.clipsStart, cameraId, quality),
		stop: () => ipcRenderer.invoke(IPC_CHANNELS.clipsStop),
	},

	recordings: {
		list: (cameraId, day) => ipcRenderer.invoke(IPC_CHANNELS.recordingsList, cameraId, day),
		play: (at) => ipcRenderer.invoke(IPC_CHANNELS.recordingsPlay, at),
		pause: () => ipcRenderer.invoke(IPC_CHANNELS.recordingsPause),
		state: () => ipcRenderer.invoke(IPC_CHANNELS.recordingsState),
		close: () => ipcRenderer.invoke(IPC_CHANNELS.recordingsClose),
	},

	autoBackup: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.autoBackupState),
		enable: (password) => ipcRenderer.invoke(IPC_CHANNELS.autoBackupEnable, password),
		chooseFolder: () => ipcRenderer.invoke(IPC_CHANNELS.autoBackupChooseFolder),
		run: () => ipcRenderer.invoke(IPC_CHANNELS.autoBackupRun),
		disable: () => ipcRenderer.invoke(IPC_CHANNELS.autoBackupDisable),
	},

	history: {
		report: (cameras) => ipcRenderer.invoke(IPC_CHANNELS.historyReport, cameras),
		list: () => ipcRenderer.invoke(IPC_CHANNELS.historyList),
		clear: () => ipcRenderer.invoke(IPC_CHANNELS.historyClear),
	},

	log: {
		size: () => ipcRenderer.invoke(IPC_CHANNELS.logSize),
		openFolder: () => ipcRenderer.invoke(IPC_CHANNELS.logOpenFolder),
		clear: () => ipcRenderer.invoke(IPC_CHANNELS.logClear),
	},

	updates: {
		state: () => ipcRenderer.invoke(IPC_CHANNELS.updatesState),
		check: () => ipcRenderer.invoke(IPC_CHANNELS.updatesCheck),
		dismiss: () => ipcRenderer.invoke(IPC_CHANNELS.updatesDismiss),
		open: () => ipcRenderer.invoke(IPC_CHANNELS.updatesOpen),
		download: () => ipcRenderer.invoke(IPC_CHANNELS.updatesDownload),
		cancel: () => ipcRenderer.invoke(IPC_CHANNELS.updatesCancel),
		install: () => ipcRenderer.invoke(IPC_CHANNELS.updatesInstall),
	},

	session: {
		state: () => ipcRenderer.invoke("session:state"),
		lock: () => ipcRenderer.invoke("session:lock"),
		report: (players, extras) => ipcRenderer.invoke("session:report", players, extras),
		monitors: () => ipcRenderer.invoke("session:monitors"),
		monitorList: () => ipcRenderer.invoke("session:monitorList"),
		chooseMonitor: (id, chosen) => ipcRenderer.invoke("session:chooseMonitor", id, chosen),
		windowLayout: () => ipcRenderer.invoke("session:windowLayout"),
		rememberLayout: (id) => ipcRenderer.invoke("session:rememberLayout", id),
		takeTarget: () => ipcRenderer.invoke("session:takeTarget"),
		watching: (on) => ipcRenderer.invoke("session:watching", on),
		metrics: () => ipcRenderer.invoke("session:metrics"),
		onChange(callback) {
			const listener = (_: IpcRendererEvent, kind: string) => callback(kind);
			ipcRenderer.on("session:change", listener);
			return () => ipcRenderer.removeListener("session:change", listener);
		},
	},
	window: {
		minimize: () => ipcRenderer.invoke(IPC_CHANNELS.windowMinimize),
		toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.windowToggleMaximize),
		close: () => ipcRenderer.invoke(IPC_CHANNELS.windowClose),
		isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.windowIsMaximized),
		onMaximizedChange: (callback) => {
			const listener = (_event: IpcRendererEvent, maximized: boolean) => callback(maximized);
			ipcRenderer.on(IPC_CHANNELS.windowMaximizedChanged, listener);
			return () => ipcRenderer.removeListener(IPC_CHANNELS.windowMaximizedChanged, listener);
		},
	},
};

contextBridge.exposeInMainWorld("myLocalCam", api);
