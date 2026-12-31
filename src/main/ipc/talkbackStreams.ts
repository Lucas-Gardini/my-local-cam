import { z } from "zod";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { go2rtcService } from "../bridge/go2rtcService";
import { listResolvedCameras } from "../cameras/cameraRepository";
import { commands } from "../commands";
import { isLocked, lockListeners } from "./lock";

const temporaryStreams = new Map<string, { owner: string; close: () => void }>();

export function registerTalkbackStreams() {
	commands.handle(C.talkbackOpen, async (caller, rawId: unknown, rawQuality: unknown) => {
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
		if (caller.gone() || isLocked()) {
			await go2rtcService.closeExtra(name);
			return null;
		}
		for (const item of temporaryStreams.values()) {
			if (item.owner === caller.id) item.close();
		}
		const forget = caller.onGone(() => close());
		const close = () => {
			temporaryStreams.delete(name);
			forget();
			void go2rtcService.closeExtra(name);
		};
		temporaryStreams.set(name, { owner: caller.id, close });
		return name;
	});

	commands.handle(C.talkbackClose, (caller, rawName: unknown) => {
		const item = temporaryStreams.get(z.string().max(128).parse(rawName));
		if (item?.owner === caller.id) item.close();
	});
	lockListeners.add(() => {
		if (isLocked()) for (const { close } of [...temporaryStreams.values()]) close();
	});
}
