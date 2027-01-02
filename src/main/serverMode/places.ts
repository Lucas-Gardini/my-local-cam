import { IPC_CHANNELS as C } from "@shared/ipc.types";

type Channel = (typeof C)[keyof typeof C];
/**
 * Who answers while the app works through the recording server. `adapted` starts there and ends here,
 * as in the layout on screen, which is of each computer.
 */
type Place = "server" | "computer" | "adapted";

/** Every channel must be here: one without a place does not compile. */
export const PLACES: Record<Channel, Place> = {
	[C.camerasList]: "server",
	[C.camerasImportJson]: "server",
	[C.camerasCreate]: "server",
	[C.camerasGetEditable]: "server",
	[C.camerasUpdate]: "server",
	[C.camerasSetFitMode]: "server",
	[C.camerasSetEnabled]: "server",
	[C.camerasSetOrientation]: "server",
	[C.camerasReorder]: "server",
	[C.camerasRemove]: "server",
	[C.camerasRestore]: "server",
	[C.camerasCheck]: "server",
	[C.camerasTest]: "server",
	[C.camerasUsbCaptureStatus]: "server",
	[C.camerasReconnect]: "server",
	[C.camerasDvrChannels]: "server",
	[C.camerasTestChannel]: "server",
	[C.camerasSync]: "server",
	[C.camerasDiscover]: "server",
	[C.camerasCancelDiscovery]: "server",
	[C.camerasFindAgain]: "server",
	[C.camerasConfirmMove]: "server",
	[C.camerasPtzCapabilities]: "server",
	[C.camerasPtz]: "server",
	[C.camerasPtzPositions]: "server",
	[C.camerasPtzGoTo]: "server",
	[C.camerasPtzSavePosition]: "server",
	[C.talkbackOpen]: "server",
	[C.talkbackClose]: "server",
	[C.talkbackMicrophone]: "computer",

	[C.layoutsList]: "server",
	[C.layoutsGetSelected]: "adapted",
	[C.layoutsCreate]: "server",
	[C.layoutsUpdate]: "server",
	[C.layoutsRemove]: "server",
	[C.layoutsRestore]: "server",
	[C.layoutsSelect]: "adapted",
	[C.layoutsDuplicate]: "server",

	[C.bridgeGetBaseUrl]: "computer",
	[C.bridgeRestart]: "server",
	[C.bridgeGetStatus]: "adapted",

	// The file is chosen here, and what goes in it comes from the server.
	[C.settingsExport]: "computer",
	[C.settingsImport]: "computer",
	[C.settingsGetPreferences]: "computer",
	[C.settingsUpdatePreferences]: "computer",
	[C.settingsSetUnlockPassword]: "computer",
	[C.settingsVerifyUnlockPassword]: "computer",

	[C.floatingState]: "computer",
	[C.floatingUpdate]: "computer",
	[C.floatingAdjust]: "computer",
	[C.floatingNudge]: "computer",

	[C.remoteState]: "server",
	[C.remoteUpdate]: "server",
	[C.remoteRename]: "server",
	[C.remotePair]: "server",
	[C.remoteRevoke]: "server",
	[C.remoteChangeDevice]: "server",

	[C.serverState]: "computer",
	[C.serverPair]: "computer",
	[C.serverUse]: "computer",
	[C.serverMove]: "computer",
	[C.serverForget]: "computer",
	[C.serverCopy]: "computer",
	[C.serverUpgrade]: "computer",
	[C.computersList]: "server",
	[C.computersPair]: "server",
	[C.computersRemove]: "server",
	[C.outsideState]: "server",
	[C.outsideLink]: "server",
	[C.outsideEnable]: "server",
	[C.outsideForget]: "server",
	[C.outsidePair]: "server",
	[C.outsideChangeDevice]: "server",
	[C.outsideRevoke]: "server",
	[C.recordingSummary]: "server",
	[C.recordingPlaces]: "server",
	[C.recordingSetCamera]: "server",
	[C.savedDay]: "server",
	[C.savedCut]: "server",
	[C.savedProtect]: "server",
	[C.savedUnprotect]: "server",
	[C.savedDownload]: "computer",
	[C.savedDownloadState]: "computer",
	[C.savedCancelDownload]: "computer",

	[C.photosSave]: "computer",
	[C.photosChooseFolder]: "computer",
	[C.photosForgetFolder]: "computer",
	[C.photosOpenFolder]: "computer",
	[C.clipsState]: "computer",
	[C.clipsStart]: "computer",
	[C.clipsStop]: "computer",

	[C.recordingsList]: "server",
	[C.recordingsPlay]: "server",
	[C.recordingsPause]: "server",
	[C.recordingsState]: "server",
	[C.recordingsClose]: "server",

	[C.autoBackupState]: "computer",
	[C.autoBackupEnable]: "computer",
	[C.autoBackupChooseFolder]: "computer",
	[C.autoBackupRun]: "computer",
	[C.autoBackupDisable]: "computer",

	[C.historyReport]: "server",
	[C.historyList]: "server",
	[C.historyClear]: "server",

	[C.logSize]: "computer",
	[C.logOpenFolder]: "computer",
	[C.logClear]: "computer",

	[C.updatesState]: "computer",
	[C.updatesCheck]: "computer",
	[C.updatesDismiss]: "computer",
	[C.updatesOpen]: "computer",
	[C.updatesDownload]: "computer",
	[C.updatesCancel]: "computer",
	[C.updatesInstall]: "computer",

	[C.language]: "computer",
	[C.windowMinimize]: "computer",
	[C.windowToggleMaximize]: "computer",
	[C.windowClose]: "computer",
	[C.windowIsMaximized]: "computer",
	[C.windowMaximizedChanged]: "computer",
};
export const placeOf = (channel: string): Place => PLACES[channel as Channel] ?? "computer";

export const SERVER_CHANNELS = Object.keys(PLACES).filter((channel) => placeOf(channel) === "server");

/** Asked by the app itself, never by a page. */
export const INTERNAL = {
	exportData: "data:export",
	restoreData: "data:restore",
	getAlerts: "alerts:get",
	setAlerts: "alerts:set",
} as const;
/** The server answers nothing else. */
export const isServerChannel = (channel: string) =>
	placeOf(channel) === "server" || channel === C.bridgeGetStatus || (Object.values(INTERNAL) as string[]).includes(channel);
