import { t } from "@shared/i18n";
import { BrowserWindow, ipcMain, type WebContents } from "electron";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { assertUnlocked } from "./lock";

export { assertUnlocked, isLocked, lock, lockListeners, unlock } from "./lock";
const trusted = new WeakSet<WebContents>();
export function isTrusted(sender: WebContents) {
	return trusted.has(sender);
}
export function trust(sender: WebContents) {
	trusted.add(sender);
}
const allowed = new Set<string>([
	C.windowMinimize,
	C.windowToggleMaximize,
	C.windowClose,
	C.windowIsMaximized,
	C.settingsVerifyUnlockPassword,
	"session:state",
]);
export const guarded: Pick<typeof ipcMain, "handle"> = {
	handle(channel, listener) {
		ipcMain.handle(channel, (event, ...args) => {
			if (!trusted.has(event.sender) || !event.senderFrame || event.senderFrame !== event.sender.mainFrame)
				throw new Error(t("Janela inválida."));
			if (!allowed.has(channel)) assertUnlocked();
			const result = listener(event, ...args);
			if (/^(layouts:(update|remove|restore|create|duplicate)|cameras:(setFitMode|setOrientation|reorder))$/.test(channel)) {
				for (const win of BrowserWindow.getAllWindows())
					if (win.webContents !== event.sender) win.webContents.send("session:change", "data");
			}
			return result;
		});
	},
};
