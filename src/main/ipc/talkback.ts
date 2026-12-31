import { t } from "@shared/i18n";
import { BrowserWindow, type Session, type WebContents } from "electron";
import { z } from "zod";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { guarded, isLocked, isTrusted, lockListeners } from "./guard";

let microphoneUntil = new WeakMap<WebContents, number>();

/** Who may use the microphone. The video itself is in `talkbackStreams.ts`. */
export function registerMicrophone(session: Session) {
	const trusted = (contents: WebContents | null, main: boolean) =>
		contents !== null && main && !contents.isDestroyed() && isTrusted(contents);
	const allowMicrophone = (contents: WebContents, url: string | undefined) =>
		!isLocked() && url === contents.mainFrame.url &&
		BrowserWindow.fromWebContents(contents)?.isFocused() === true &&
		Date.now() < (microphoneUntil.get(contents) ?? 0);

	session.setPermissionCheckHandler((contents, permission, _origin, details) => {
		if (!contents || !trusted(contents, details.isMainFrame)) return false;
		if (permission === "media")
			return details.mediaType === "audio" && allowMicrophone(contents, details.requestingUrl);
		return permission === "fullscreen" || permission === "clipboard-sanitized-write";
	});
	session.setPermissionRequestHandler((contents, permission, callback, details) => {
		if (!trusted(contents, details.isMainFrame)) return callback(false);
		if (permission === "media") {
			const { mediaTypes } = details as Electron.MediaAccessPermissionRequest;
			return callback(
				mediaTypes?.length === 1 && mediaTypes[0] === "audio" &&
				allowMicrophone(contents, details.requestingUrl),
			);
		}
		callback(permission === "fullscreen" || permission === "clipboard-sanitized-write");
	});

	guarded.handle(C.talkbackMicrophone, ({ sender }, active: unknown) => {
		if (z.boolean().parse(active)) {
			if (!BrowserWindow.fromWebContents(sender)?.isFocused()) throw new Error(t("Janela sem foco."));
			microphoneUntil.set(sender, Date.now() + 5_000);
		} else microphoneUntil.delete(sender);
	});

	lockListeners.add(() => {
		if (isLocked()) microphoneUntil = new WeakMap();
	});
}
