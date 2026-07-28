import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC_CHANNELS, type MyLocalCamApi } from "@shared/ipc.types";

const api: MyLocalCamApi = {
	cameras: {
		list: () => ipcRenderer.invoke(IPC_CHANNELS.camerasList),
		importJson: (json) => ipcRenderer.invoke(IPC_CHANNELS.camerasImportJson, json),
		create: (input) => ipcRenderer.invoke(IPC_CHANNELS.camerasCreate, input),
		getEditable: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasGetEditable, id),
		update: (id, input) => ipcRenderer.invoke(IPC_CHANNELS.camerasUpdate, id, input),
		setFitMode: (id, fitMode) => ipcRenderer.invoke(IPC_CHANNELS.camerasSetFitMode, id, fitMode),
		remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasRemove, id),
		test: (input) => ipcRenderer.invoke(IPC_CHANNELS.camerasTest, input),
		reconnect: (id) => ipcRenderer.invoke(IPC_CHANNELS.camerasReconnect, id),
	},

	layouts: {
		list: () => ipcRenderer.invoke(IPC_CHANNELS.layoutsList),
		getSelected: () => ipcRenderer.invoke(IPC_CHANNELS.layoutsGetSelected),
		create: (input) => ipcRenderer.invoke(IPC_CHANNELS.layoutsCreate, input),
		update: (layout) => ipcRenderer.invoke(IPC_CHANNELS.layoutsUpdate, layout),
		remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsRemove, id),
		select: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsSelect, id),
		duplicate: (id) => ipcRenderer.invoke(IPC_CHANNELS.layoutsDuplicate, id),
	},

	bridge: {
		getBaseUrl: () => ipcRenderer.invoke(IPC_CHANNELS.bridgeGetBaseUrl),
		restart: () => ipcRenderer.invoke(IPC_CHANNELS.bridgeRestart),
		getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.bridgeGetStatus),
	},

	settings: {
		export: () => ipcRenderer.invoke(IPC_CHANNELS.settingsExport),
		import: () => ipcRenderer.invoke(IPC_CHANNELS.settingsImport),
		getPreferences: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetPreferences),
		updatePreferences: (input) => ipcRenderer.invoke(IPC_CHANNELS.settingsUpdatePreferences, input),
		setUnlockPassword: (password) => ipcRenderer.invoke(IPC_CHANNELS.settingsSetUnlockPassword, password),
		verifyUnlockPassword: (password) => ipcRenderer.invoke(IPC_CHANNELS.settingsVerifyUnlockPassword, password),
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
