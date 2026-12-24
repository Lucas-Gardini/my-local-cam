import type { RemoteState } from "@shared/remote.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { updateRemoteInputSchema } from "@shared/schemas";
import { z } from "zod";
import videoClient from "../../renderer/src/lib/video-rtc.js?raw";
import { go2rtcBaseUrl } from "../bridge/go2rtcService";
import { listCameras, toViewModel } from "../cameras/cameraRepository";
import { guarded, isLocked } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { applicationStore } from "../storage/applicationStore";
import { createAccess } from "./access";
import { localAddresses } from "./address";
import app from "./page/app.js?raw";
import page from "./page/index.html?raw";
import style from "./page/style.css?raw";
import { createRemoteServer, type RemoteServer } from "./server";

const PORTS = [8377, 8378, 8379, 8380, 8381];
const script = "text/javascript; charset=utf-8";
const assets = {
	"/": { type: "text/html; charset=utf-8", body: page },
	"/app.js": { type: script, body: app },
	"/video-rtc.js": { type: script, body: videoClient },
	"/style.css": { type: "text/css; charset=utf-8", body: style },
};

/** Opt-in, view-only access for phones, TVs and other computers. go2rtc itself stays on loopback. */
export function registerRemoteAccess() {
	const read = () => applicationStore.getRemote();
	const changed = () => {
		if (!isLocked()) notify("remote");
	};
	const access = createAccess({
		read: () => read().devices,
		write: (devices) => applicationStore.setRemote({ ...read(), devices }),
		now: Date.now,
	});
	const enabledCameras = () => listCameras().filter((camera) => camera.enabled);
	const shared = () => {
		const ids = read().cameraIds ?? [];
		return enabledCameras()
			.filter((camera) => ids.includes(camera.id))
			.map(toViewModel);
	};

	let server: RemoteServer | null = null;
	let port: number | null = null;
	let error = false;
	let disposed = false;
	let queue = Promise.resolve();
	let ticks = 0;
	const timer = setInterval(() => {
		server?.sweep();
		if (++ticks % 3 === 0) server?.heartbeat();
	}, 5000);
	timer.unref();

	/** Starts or stops the server to match the setting, one change at a time. */
	function apply(): Promise<void> {
		queue = queue.then(async () => {
			const on = read().enabled && !disposed;
			if (!on && server) {
				const closing = server;
				server = null;
				port = null;
				await closing.close();
			}
			if (!on) error = false;
			if (!on || server) return;
			const next = createRemoteServer({
				access,
				cameras: shared,
				isLocked,
				changed,
				bridgeUrl: () => go2rtcBaseUrl().replace(/^http/, "ws"),
				assets,
			});
			try {
				port = await next.listen(PORTS);
				server = next;
				error = false;
			} catch {
				error = true;
			}
		});
		return queue;
	}

	async function state(): Promise<RemoteState> {
		return {
			enabled: read().enabled,
			port,
			error,
			addresses: await localAddresses(),
			cameraIds: shared().map((camera) => camera.id),
			devices: access.list().map(({ id, name, lastSeen }) => {
				const watching = server?.isWatching(id) ?? false;
				return { id, name, lastSeen, watching };
			}),
			pairing: access.pairing(),
		};
	}

	guarded.handle(IPC_CHANNELS.remoteState, state);
	guarded.handle(IPC_CHANNELS.remoteUpdate, async (_event, raw: unknown) => {
		const input = updateRemoteInputSchema.parse(raw);
		const current = read();
		// Starts with the cameras that exist now. The ones added later are shared only if chosen.
		const cameraIds = input.cameraIds ?? current.cameraIds ?? enabledCameras().map((camera) => camera.id);
		applicationStore.setRemote({ ...current, ...input, cameraIds });
		if (!read().enabled) access.cancel();
		server?.sweep();
		await apply();
		changed();
		return state();
	});
	guarded.handle(IPC_CHANNELS.remotePair, () => {
		if (!server) throw new Error("Acesso desligado.");
		access.pair();
		changed();
	});
	guarded.handle(IPC_CHANNELS.remoteRevoke, (_event, id: unknown) => {
		access.revoke(z.string().max(64).parse(id));
		server?.sweep();
		changed();
	});
	void apply();

	return {
		watching: () => (server?.watching() ?? 0) > 0,
		/** Locking the app or removing a camera must end the video at once. */
		sweep: () => server?.sweep(),
		dispose() {
			disposed = true;
			clearInterval(timer);
			return apply();
		},
	};
}
export type RemoteAccess = ReturnType<typeof registerRemoteAccess>;
