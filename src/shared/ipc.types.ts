import type { Language } from "./i18n";
import type {
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraMutation,
	CameraSearch,
	PtzCapabilities,
	PtzMove,
	PtzPositions,
	UsbCaptureStatus,
	CameraTestResult,
	CameraViewModel,
	DvrChannel,
	DvrInput,
	FoundDevice,
	ImportResult,
} from "./camera.types";
import type { FloatingPreferences, FloatingState } from "./floating.types";
import type { Orientation } from "./orientation";
import type { AutoBackupState } from "./autoBackup";
import type { ClipState } from "./clips";
import type { CameraHistory, CameraReport } from "./history";
import type { StreamStats } from "./streamStats";
import type { PlaybackState, RecordingDay } from "./recordings";
import type { OutsidePermissions, OutsideState } from "./outside.types";
import type { RemoteKeepAwake, RemoteState } from "./remote.types";
import type { DownloadState, SavedDay } from "./savedRecordings";
import type { PairedComputers, RecordingPlaces, RecordingSummary, ServerState } from "./server.types";
import type { CameraLayout, CreateLayoutInput } from "./layout.types";
import type { AppPreferences, CameraQuality, MonitorInfo, UnlockResult, UpdatePreferencesInput, UpdateState } from "./settings.types";

export type BridgeState = "stopped" | "starting" | "ready" | "error";

export interface BridgeStatus {
	state: BridgeState;
	baseUrl: string;
	message?: string;
}

export interface SettingsExportResult {
	ok: boolean;
	path?: string;
	message?: string;
}

export interface SettingsImportResult {
	ok: boolean;
	cameraCount?: number;
	layoutCount?: number;
	message?: string;
}

/** Bytes owned by the app's processes, without the memory they share. */
export interface AppMemory {
	total: number;
	interface: number;
	video: number;
	main: number;
	other: number;
}

export interface SessionState {
	locked: boolean;
	/** Time left before another password is accepted, after wrong ones. */
	unlockWaitMs: number;
	auxiliary: boolean;
	/** Linux without a password vault. */
	weakStorage: boolean;
}

/** What a shortcut or another program asked to see. */
export interface OpenTarget {
	layoutId?: string;
	cameraId?: string;
	/** What could not be opened, ready to show. */
	problems: string[];
}

export interface MyLocalCamApi {
	/** Of the interface, known before the page draws anything. */
	language: Language;
	talkback: {
		open(id: string, quality: CameraQuality): Promise<string | null>;
		close(stream: string): Promise<void>;
		microphone(active: boolean): Promise<void>;
	};
	cameras: {
		list(): Promise<CameraViewModel[]>;
		importJson(json: string): Promise<ImportResult>;
		create(input: CameraInput): Promise<CameraMutation>;
		getEditable(id: string): Promise<CameraEditableFields>;
		update(id: string, input: CameraInput): Promise<CameraMutation>;
		setFitMode(id: string, fitMode: CameraFitMode): Promise<CameraViewModel>;
		setOrientation(id: string, orientation: Orientation): Promise<CameraViewModel>;
		/** Every camera, in the new order. */
		reorder(ids: string[]): Promise<void>;
		/** A paused camera opens no connection, anywhere. */
		setEnabled(id: string, enabled: boolean): Promise<CameraMutation>;
		remove(id: string): Promise<CameraMutation>;
		/** Undoes a recent `remove`, with the password and the places in the layouts. */
		restore(id: string): Promise<CameraMutation>;
		/**
		 * Connects once to a stored camera. Rejects if the bridge is not available. `refused`: after a
		 * refused password, the cameras that use the same one in the same device, this one included.
		 */
		check(id: string): Promise<{ ok: boolean; message: string; refused?: string[] }>;
		test(input: CameraInput, id?: string): Promise<CameraTestResult>;
		usbCaptureStatus(forceRefresh?: boolean): Promise<UsbCaptureStatus>;
		/** Channels of a DVR, still untested. */
		dvrChannels(input: DvrInput): Promise<{ ok: true; channels: DvrChannel[] } | { ok: false; message: string }>;
		/** Like `test`, only in SD. */
		testChannel(input: CameraInput): Promise<CameraTestResult>;
		reconnect(id: string): Promise<CameraMutation>;
		sync(): Promise<boolean>;
		/** Every local network, ONVIF and XMEye. */
		discover(): Promise<FoundDevice[]>;
		/** Looks for a camera whose IP may have changed. */
		findAgain(id: string): Promise<CameraSearch>;
		/** Accepts the address `findAgain` has just suggested. The password only goes there after this. */
		confirmMove(id: string, to: string): Promise<CameraMutation>;
		cancelDiscovery(): Promise<void>;
		ptzCapabilities(id: string): Promise<PtzCapabilities>;
		/** Null stops. The camera also stops 1.5 s after the last call, so holding a button must repeat it. */
		ptz(id: string, move: PtzMove | null): Promise<void>;
		/** Places saved in the camera itself. Call it after `ptzCapabilities`. Null if it has none of this. */
		ptzPositions(id: string): Promise<PtzPositions | null>;
		/** `null` is the home position. */
		ptzGoTo(id: string, token: string | null): Promise<void>;
		/** Saves where the camera is now. `exists`: nothing changed, ask before calling again with `replace`. */
		ptzSavePosition(
			id: string,
			name: string,
			replace: boolean,
		): Promise<{ state: "saved" | "exists"; current: PtzPositions }>;
	};

	layouts: {
		list(): Promise<CameraLayout[]>;
		getSelected(): Promise<CameraLayout | null>;
		create(input: CreateLayoutInput): Promise<CameraLayout>;
		update(layout: CameraLayout): Promise<void>;
		remove(id: string): Promise<void>;
		/** Undoes a recent `remove`. False if it is too late. */
		restore(id: string): Promise<boolean>;
		select(id: string): Promise<void>;
		duplicate(id: string): Promise<CameraLayout>;
	};

	bridge: {
		getBaseUrl(): Promise<string>;
		restart(): Promise<void>;
		getStatus(): Promise<BridgeStatus>;
	};

	settings: {
		export(password?: string): Promise<SettingsExportResult>;
		import(password?: string): Promise<SettingsImportResult>;
		getPreferences(): Promise<AppPreferences>;
		updatePreferences(input: UpdatePreferencesInput): Promise<AppPreferences>;
		setUnlockPassword(password: string | null, current?: string): Promise<void>;
		verifyUnlockPassword(password: string): Promise<UnlockResult>;
	};

	floating: {
		state(): Promise<FloatingState>;
		update(input: Partial<FloatingPreferences>): Promise<FloatingState>;
		/** Lets the user drag and resize the window. Turning it off saves the place. */
		adjust(on: boolean): Promise<void>;
		/** The same by the keyboard, in pixels, only while adjusting. */
		nudge(x: number, y: number, resize: boolean): Promise<void>;
	};

	remote: {
		state(): Promise<RemoteState>;
		update(input: { enabled?: boolean; cameraIds?: string[]; keepAwake?: RemoteKeepAwake }): Promise<RemoteState>;
		/** Empty draws a name. False when it is taken or the network did not answer: the previous one stays. */
		rename(name: string): Promise<boolean>;
		/** Creates a one-time code. The previous one stops working. */
		pair(): Promise<void>;
		revoke(deviceId: string): Promise<void>;
		/** In `cameraIds`, null means every camera shared with all devices. */
		changeDevice(deviceId: string, input: { name?: string; cameraIds?: string[] | null; recordings?: boolean; control?: boolean }): Promise<void>;
	};

	/** The recording server, when there is one. */
	server: {
		state(): Promise<ServerState>;
		/** Keeps the server for later: the cameras on screen are still the ones of this computer. */
		pair(code: string): Promise<{ ok: true } | { ok: false; message: string }>;
		/** Changes where the cameras are, and reloads every window. */
		use(server: boolean): Promise<void>;
		/** The server changed address. */
		move(address: string): Promise<void>;
		/** Goes back to this computer first. */
		forget(): Promise<void>;
		/** Sends the cameras and layouts of this computer to an empty server. */
		copy(): Promise<{ ok: true } | { ok: false; message: string }>;
		/** Asks the server to install the newest version, when its administrator allowed it. */
		upgrade(): Promise<void>;
		computers(): Promise<PairedComputers>;
		/** Creates a one-time code for another computer. */
		pairComputer(): Promise<void>;
		removeComputer(id: string): Promise<void>;
		recording(): Promise<RecordingSummary>;
		places(): Promise<RecordingPlaces>;
		setCamera(id: string, change: { disk?: string | null; sound?: boolean }): Promise<void>;
	};
	/** Only with the recording server: the way in from the internet, through a server of the user. */
	outside: {
		state(): Promise<OutsideState>;
		link(code: string): Promise<OutsideState>;
		enable(on: boolean): Promise<OutsideState>;
		forget(): Promise<OutsideState>;
		/** Creates a one-time code for a phone, which sees only these cameras. */
		pair(cameraIds: string[], permissions?: OutsidePermissions): Promise<OutsideState>;
		changeDevice(id: string, input: { name?: string; cameraIds?: string[] } & OutsidePermissions): Promise<OutsideState>;
		/** Null removes all of them. */
		revoke(id: string | null): Promise<OutsideState>;
	};
	/** What the recording server keeps. */
	saved: {
		day(cameraId: string, day: string): Promise<SavedDay>;
		/** Closes the file being recorded, so what has just happened can be seen. */
		cut(cameraId: string): Promise<void>;
		protect(cameraId: string, from: number, to: number): Promise<void>;
		unprotect(id: string): Promise<void>;
		/** Every file that touches the period, to the folder of photos and clips. */
		download(cameraId: string, day: string, from: number, to: number): Promise<{ state: "started" | "no-folder" } | { state: "failed"; message: string }>;
		downloadState(): Promise<DownloadState>;
		cancelDownload(): Promise<void>;
	};

	photos: {
		/** Goes to the chosen folder, with the name of the camera and the time. */
		save(
			cameraId: string,
			png: Uint8Array,
		): Promise<{ state: "saved" | "no-folder" } | { state: "failed"; message: string }>;
		/** False if the user gave up. */
		chooseFolder(): Promise<boolean>;
		/** Goes back to asking where to save each photo. */
		forgetFolder(): Promise<void>;
		openFolder(): Promise<void>;
	};

	/** Records what is on screen to the folder of the photos, only when asked and for a few minutes. One at a time. */
	clips: {
		state(): Promise<ClipState>;
		start(
			cameraId: string,
			quality: CameraQuality,
		): Promise<{ state: "recording" | "no-folder" } | { state: "failed"; message: string }>;
		stop(): Promise<void>;
	};

	/** What the DVR itself recorded. One playback at a time. */
	recordings: {
		/** `day` as `2026-12-27`. */
		list(cameraId: string, day: string): Promise<RecordingDay>;
		/** Plays the day last listed. Returns the name of the stream, which stays the same while seeking. */
		play(at: number): Promise<string>;
		pause(): Promise<void>;
		state(): Promise<PlaybackState | null>;
		close(): Promise<void>;
	};

	/** Protected copies of the backup, at most one a day, only when something changed. */
	autoBackup: {
		state(): Promise<AutoBackupState>;
		/** Asks for the folder and makes the first copy. Stays off if the user gave up. */
		enable(password: string): Promise<AutoBackupState>;
		chooseFolder(): Promise<AutoBackupState>;
		run(): Promise<AutoBackupState>;
		/** The copies already made stay in the folder. */
		disable(): Promise<AutoBackupState>;
	};

	/** When each camera was down, from what the open videos show. Only on this computer. */
	history: {
		/** Everything this page knows now. Replaces its previous report. */
		report(cameras: CameraReport[]): Promise<void>;
		list(): Promise<CameraHistory[]>;
		clear(): Promise<void>;
	};

	/** Local record of errors, without names, addresses or passwords. */
	log: {
		/** In bytes. */
		size(): Promise<number>;
		openFolder(): Promise<void>;
		clear(): Promise<void>;
	};

	updates: {
		state(): Promise<UpdateState>;
		/** Rejects when GitHub does not answer. */
		check(): Promise<UpdateState>;
		dismiss(): Promise<void>;
		/** Opens the page of the new version in the browser. */
		open(): Promise<void>;
		/** Settles when the download ends, well or not. The result is in `state`. */
		download(): Promise<void>;
		cancel(): Promise<void>;
		/** Closes the app, installs what was downloaded and opens the new version. */
		install(): Promise<void>;
	};

	session: {
		state(): Promise<SessionState>;
		/** Does nothing without an unlock password. */
		lock(): Promise<void>;
		onChange(callback: (kind: string) => void): () => void;
		/** Opens a window on each chosen monitor. Returns how many there are. */
		monitors(): Promise<number>;
		monitorList(): Promise<MonitorInfo[]>;
		chooseMonitor(id: number, chosen: boolean): Promise<MonitorInfo[]>;
		/** Layout remembered for the monitor of this window. Null in the main one. */
		windowLayout(): Promise<string | null>;
		rememberLayout(id: string): Promise<void>;
		/** Once per request, only for the main window. `onChange` says "open" when there is another. */
		takeTarget(): Promise<OpenTarget | null>;
		/** Whether this window is showing Ao vivo, to hold the screen on. */
		watching(on: boolean): Promise<void>;
		/** Saves what is on screen to a file, without names or addresses. */
		report(
			players: { status: string; attempts: number; resolution: string | null }[],
			extras: { streams: StreamStats[]; log: boolean },
		): Promise<void>;
		metrics(): Promise<{
			uptime: number;
			appCpu: number;
			appMemory: AppMemory;
			bridgeCpu: number | null;
			bridgeMemory: number | null;
		}>;
	};
	window: {
		minimize(): Promise<void>;
		toggleMaximize(): Promise<void>;
		close(): Promise<void>;
		isMaximized(): Promise<boolean>;
		/** Returns an unsubscribe function. */
		onMaximizedChange(callback: (maximized: boolean) => void): () => void;
	};
}

export const IPC_CHANNELS = {
	camerasList: "cameras:list",
	camerasImportJson: "cameras:importJson",
	camerasCreate: "cameras:create",
	camerasGetEditable: "cameras:getEditable",
	camerasUpdate: "cameras:update",
	camerasSetFitMode: "cameras:setFitMode",
	camerasSetEnabled: "cameras:setEnabled",
	camerasSetOrientation: "cameras:setOrientation",
	camerasReorder: "cameras:reorder",
	camerasRemove: "cameras:remove",
	camerasRestore: "cameras:restore",
	camerasCheck: "cameras:check",
	camerasTest: "cameras:test",
	camerasUsbCaptureStatus: "cameras:usbCaptureStatus",
	talkbackOpen: "talkback:open",
	talkbackClose: "talkback:close",
	talkbackMicrophone: "talkback:microphone",
	camerasReconnect: "cameras:reconnect",
	camerasDvrChannels: "cameras:dvrChannels",
	camerasTestChannel: "cameras:testChannel",
	camerasSync: "cameras:sync",
	camerasDiscover: "cameras:discover",
	camerasCancelDiscovery: "cameras:cancelDiscovery",
	camerasFindAgain: "cameras:findAgain",
	camerasConfirmMove: "cameras:confirmMove",
	camerasPtzCapabilities: "cameras:ptzCapabilities",
	camerasPtz: "cameras:ptz",
	camerasPtzPositions: "cameras:ptzPositions",
	camerasPtzGoTo: "cameras:ptzGoTo",
	camerasPtzSavePosition: "cameras:ptzSavePosition",

	layoutsList: "layouts:list",
	layoutsGetSelected: "layouts:getSelected",
	layoutsCreate: "layouts:create",
	layoutsUpdate: "layouts:update",
	layoutsRemove: "layouts:remove",
	layoutsRestore: "layouts:restore",
	layoutsSelect: "layouts:select",
	layoutsDuplicate: "layouts:duplicate",

	bridgeGetBaseUrl: "bridge:getBaseUrl",
	bridgeRestart: "bridge:restart",
	bridgeGetStatus: "bridge:getStatus",

	settingsExport: "settings:export",
	settingsImport: "settings:import",
	settingsGetPreferences: "settings:getPreferences",
	settingsUpdatePreferences: "settings:updatePreferences",
	settingsSetUnlockPassword: "settings:setUnlockPassword",
	settingsVerifyUnlockPassword: "settings:verifyUnlockPassword",

	floatingState: "floating:state",
	floatingUpdate: "floating:update",
	floatingAdjust: "floating:adjust",
	floatingNudge: "floating:nudge",

	remoteState: "remote:state",
	remoteUpdate: "remote:update",
	remoteRename: "remote:rename",
	remotePair: "remote:pair",
	remoteRevoke: "remote:revoke",
	remoteChangeDevice: "remote:changeDevice",

	serverState: "server:state",
	serverPair: "server:pair",
	serverUse: "server:use",
	serverMove: "server:move",
	serverForget: "server:forget",
	serverCopy: "server:copy",
	serverUpgrade: "server:upgrade",
	computersList: "computers:list",
	computersPair: "computers:pair",
	computersRemove: "computers:remove",
	outsideState: "outside:state",
	outsideLink: "outside:link",
	outsideEnable: "outside:enable",
	outsideForget: "outside:forget",
	outsidePair: "outside:pair",
	outsideChangeDevice: "outside:changeDevice",
	outsideRevoke: "outside:revoke",
	recordingSummary: "recording:summary",
	recordingPlaces: "recording:places",
	recordingSetCamera: "recording:setCamera",
	savedDay: "saved:day",
	savedCut: "saved:cut",
	savedProtect: "saved:protect",
	savedUnprotect: "saved:unprotect",
	savedDownload: "saved:download",
	savedDownloadState: "saved:downloadState",
	savedCancelDownload: "saved:cancelDownload",

	photosSave: "photos:save",
	photosChooseFolder: "photos:chooseFolder",
	photosForgetFolder: "photos:forgetFolder",
	photosOpenFolder: "photos:openFolder",

	clipsState: "clips:state",
	clipsStart: "clips:start",
	clipsStop: "clips:stop",

	recordingsList: "recordings:list",
	recordingsPlay: "recordings:play",
	recordingsPause: "recordings:pause",
	language: "language",
	recordingsState: "recordings:state",
	recordingsClose: "recordings:close",

	autoBackupState: "autoBackup:state",
	autoBackupEnable: "autoBackup:enable",
	autoBackupChooseFolder: "autoBackup:chooseFolder",
	autoBackupRun: "autoBackup:run",
	autoBackupDisable: "autoBackup:disable",

	historyReport: "history:report",
	historyList: "history:list",
	historyClear: "history:clear",

	logSize: "log:size",
	logOpenFolder: "log:openFolder",
	logClear: "log:clear",

	updatesState: "updates:state",
	updatesCheck: "updates:check",
	updatesDismiss: "updates:dismiss",
	updatesOpen: "updates:open",
	updatesDownload: "updates:download",
	updatesCancel: "updates:cancel",
	updatesInstall: "updates:install",

	windowMinimize: "window:minimize",
	windowToggleMaximize: "window:toggleMaximize",
	windowClose: "window:close",
	windowIsMaximized: "window:isMaximized",
	windowMaximizedChanged: "window:maximizedChanged",
} as const;
