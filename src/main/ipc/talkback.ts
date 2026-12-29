import { t } from "@shared/i18n";
import { BrowserWindow, type Session, type WebContents } from "electron";
import { z } from "zod";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { go2rtcService } from "../bridge/go2rtcService";
import { listResolvedCameras } from "../cameras/cameraRepository";
import { guarded, isLocked, isTrusted, lockListeners } from "./guard";

let microphoneUntil = new WeakMap<WebContents, number>();
const temporaryStreams = new Map<string, { owner: WebContents; close: () => void }>();

export function registerTalkback(session: Session) {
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

	guarded.handle(C.talkbackOpen, async ({ sender }, rawId: unknown, rawQuality: unknown) => {
		const id = z.string().max(1024).parse(rawId);
		const high = z.enum(["low", "high"]).parse(rawQuality) === "high";
		const camera = listResolvedCameras().find((item) => item.id === id);
		if (!camera) return null;
		const source = high ? camera.highSource : camera.lowSource;
		if (/^(rtsp|tapo):\/\//i.test(source)) return high ? camera.highStreamName : camera.lowStreamName;
		if (!/^dvrip:\/\//i.test(source)) return null;

		// The ordinary DVR source has receive tracks only. Its own talk connection
		// is derived from saved credentials here and stays inside the bridge.
		const target = new URL(source);
		// DVR-IP talk goes to the recorder itself. go2rtc's talk command
		// does not select a channel, so do not attribute it to other inputs.
		if ((target.searchParams.get("channel") ?? "0") !== "0") return null;
		target.search = "?backchannel=1";
		const name = await go2rtcService.openExtra(target.toString());
		if (sender.isDestroyed() || isLocked()) {
			await go2rtcService.closeExtra(name);
			return null;
		}
		for (const item of temporaryStreams.values()) {
			if (item.owner === sender) item.close();
		}
		const close = () => {
			temporaryStreams.delete(name);
			sender.removeListener("destroyed", close);
			sender.removeListener("render-process-gone", close);
			sender.removeListener("did-start-navigation", closeOnNavigate);
			void go2rtcService.closeExtra(name);
		};
		const closeOnNavigate = (_event: unknown, _url: string, inPlace: boolean, isMainFrame: boolean) => {
			if (isMainFrame && !inPlace) close();
		};
		temporaryStreams.set(name, { owner: sender, close });
		sender.once("destroyed", close);
		sender.once("render-process-gone", close);
		sender.on("did-start-navigation", closeOnNavigate);
		return name;
	});

	guarded.handle(C.talkbackClose, ({ sender }, rawName: unknown) => {
		const item = temporaryStreams.get(z.string().max(128).parse(rawName));
		if (item?.owner === sender) item.close();
	});
	lockListeners.add(() => {
		if (!isLocked()) return;
		microphoneUntil = new WeakMap();
		for (const { close } of temporaryStreams.values()) close();
	});
}
