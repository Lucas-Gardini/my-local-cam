import { t } from "@shared/i18n";
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { type Caller, commands, createCaller, runCommand } from "../commands";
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
const callers = new WeakMap<WebContents, Caller>();
/** The same for the whole life of a page. A page that reloads is another one. */
export function callerOf(contents: WebContents): Caller {
	const known = callers.get(contents);
	if (known) return known;
	const { caller, leave } = createCaller(String(contents.id));
	callers.set(contents, caller);
	const gone = () => {
		callers.delete(contents);
		contents.off("destroyed", gone);
		contents.off("render-process-gone", gone);
		contents.off("did-start-navigation", navigated);
		leave();
	};
	const navigated = ({ isMainFrame, isSameDocument }: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
		if (isMainFrame && !isSameDocument) gone();
	};
	contents.once("destroyed", gone);
	contents.once("render-process-gone", gone);
	contents.on("did-start-navigation", navigated);
	return caller;
}
export const guarded: Pick<typeof ipcMain, "handle"> = {
	handle(channel, listener) {
		ipcMain.handle(channel, (event, ...args) => {
			if (!trusted.has(event.sender) || !event.senderFrame || event.senderFrame !== event.sender.mainFrame)
				throw new Error(t("Janela inválida."));
			if (!allowed.has(channel)) assertUnlocked();
			return listener(event, ...args);
		});
	},
};

type Forward = (channel: string, caller: Caller, args: unknown[]) => Promise<unknown>;
/**
 * Connects what the pages ask to who answers. `elsewhere` is the recording server, when it answers for this channel.
 * `only` are the channels that nobody answers here.
 */
export function serveCommands(elsewhere: (channel: string) => Forward | null, only: string[]): void {
	for (const channel of new Set([...commands.channels(), ...only]))
		guarded.handle(channel, ({ sender }: IpcMainInvokeEvent, ...args) =>
			(elsewhere(channel) ?? runCommand)(channel, callerOf(sender), args),
		);
}
