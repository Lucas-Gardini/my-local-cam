import { t } from "@shared/i18n";
import type { RemoteState } from "@shared/remote.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { changeDeviceInputSchema, updateRemoteInputSchema } from "@shared/schemas";
import { cleanRemoteName, REMOTE_NAME, remoteHost, remoteNameOf } from "@shared/remoteName";
import { z } from "zod";
import { go2rtcBaseUrl } from "../bridge/go2rtcService";
import { listCameras, toViewModel } from "../cameras/cameraRepository";
import { ptz, ptzCapabilities, ptzGoTo, ptzPositions } from "../cameras/devices";
import { commands } from "../commands";
import { publish } from "../events";
import { isLocked } from "../ipc/lock";
import { applicationStore } from "../storage/applicationStore";
import { createAccess } from "./access";
import { createAdvertisement } from "./advertisement";
import { localAddresses } from "./address";
import { pageAssets } from "./assets";
import { createControl, type Talk } from "./control";
import { announceRemote, newRemoteName } from "./mdns";
import { allowedCameras, chosenCameras, chosenForDevice, remoteLayouts } from "./shared";
import { createRemoteServer, type Recordings, type RemoteServer } from "./server";
import type { Admit } from "./upstream";

const PORTS = [8377, 8378, 8379, 8380, 8381];

/** The cameras that a device with the `control` permission may move, and speak through when there is `talk`. */
export const cameraControl = (options: { admit?: Admit; talk?: Talk } = {}) =>
	createControl({
		camera: (id) => listCameras().find((camera) => camera.id === id),
		ptz: { capabilities: ptzCapabilities, move: ptz, positions: ptzPositions, goTo: ptzGoTo },
		...options,
	});

/** Opt-in access for phones, TVs and other computers. go2rtc itself stays on loopback. */
export function registerRemoteAccess({
	suspended = () => false,
	admit,
	recordings,
	host,
}: {
	suspended?: () => boolean;
	admit?: Admit;
	/** Only the recording server has them. */
	recordings?: Recordings;
	/** The only address to listen on, and then the name is not announced. Without it, all of the local network. */
	host?: string;
} = {}) {
	const read = () => applicationStore.getRemote();
	const control = cameraControl({ admit });
	const changed = () => {
		if (!isLocked()) publish("remote");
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
	const advertisement = createAdvertisement({
		address: async () => (await localAddresses())[0]?.address,
		announce: announceRemote,
		read: () => read().hostname,
		save: (hostname) => applicationStore.setRemote({ ...read(), hostname }),
		changed,
	});
	const timer = setInterval(() => {
		server?.sweep();
		if (++ticks % 3 === 0) server?.heartbeat();
		const hostname = advertisement.hostname();
		void advertisement.refresh().then(() => {
			if (hostname !== advertisement.hostname()) changed();
		}).catch(() => {});
	}, 5000);
	timer.unref();

	/** Starts or stops the server to match the setting, one change at a time. */
	function apply(): Promise<void> {
		queue = queue.then(async () => {
			const on = read().enabled && !disposed && !suspended();
			if (!on && server) {
				const closing = server;
				server = null;
				port = null;
				advertisement.stop();
				await closing.close();
			}
			if (!on) error = false;
			if (!on || server) return;
			const next = createRemoteServer({
				access,
				cameras: (device) => allowedCameras(shared(), device),
				layouts: (allowed) => remoteLayouts(applicationStore.getLayouts(), allowed),
				isLocked,
				admit,
				recordings,
				control,
				changed,
				bridgeUrl: () => go2rtcBaseUrl().replace(/^http/, "ws"),
				assets: pageAssets,
				hostname: advertisement.hostname,
			});
			try {
				const preferred = read().preferredPort;
				const orderedPorts = preferred && PORTS.includes(preferred)
					? [preferred, ...PORTS.filter((candidate) => candidate !== preferred)]
					: PORTS;
				port = await next.listen(orderedPorts, host);
				server = next;
				if (!host) advertisement.start();
				if (preferred !== orderedPorts[0]) {
					applicationStore.setRemote({ ...read(), preferredPort: port });
				}
				error = false;
			} catch {
				error = true;
			}
			await advertisement.refresh().catch(() => {});
		});
		return queue;
	}

	async function state(): Promise<RemoteState> {
		const { hostname } = read();
		const listed = shared().map((camera) => camera.id);
		return {
			enabled: read().enabled,
			keepAwake: read().keepAwake ?? "plugged",
			port,
			error,
			hostname: advertisement.hostname(),
			name: hostname && REMOTE_NAME.test(hostname) ? remoteNameOf(hostname) : null,
			addresses: await localAddresses(),
			cameraIds: listed,
			devices: access.list().map(({ id, name, lastSeen, cameraIds, recordings = true, control }) => {
				const watching = server?.isWatching(id) ?? false;
				return { id, name, lastSeen, watching, recordings, control: control === true, cameraIds: cameraIds?.filter((camera) => listed.includes(camera)) ?? null };
			}),
			pairing: access.pairing(),
		};
	}

	commands.handle(IPC_CHANNELS.remoteState, state);
	commands.handle(IPC_CHANNELS.remoteUpdate, async (_caller, raw: unknown) => {
		const input = updateRemoteInputSchema.parse(raw);
		const current = read();
		// Cameras added later are shared only if chosen.
		const cameraIds = chosenCameras(input.cameraIds, current.cameraIds, listCameras());
		applicationStore.setRemote({ ...current, ...input, cameraIds });
		if (!read().enabled) access.cancel();
		server?.sweep();
		await apply();
		changed();
		return state();
	});
	commands.handle(IPC_CHANNELS.remoteRename, async (_caller, raw: unknown) => {
		const typed = z.string().max(200).parse(raw);
		const renamed = await advertisement.rename(typed.trim() ? remoteHost(cleanRemoteName(typed)) : newRemoteName());
		changed();
		return renamed;
	});
	commands.handle(IPC_CHANNELS.remotePair, () => {
		if (!server) throw new Error(t("Acesso desligado."));
		access.pair();
		changed();
	});
	commands.handle(IPC_CHANNELS.remoteRevoke, (_caller, id: unknown) => {
		access.revoke(z.string().max(64).parse(id));
		server?.sweep();
		changed();
	});
	commands.handle(IPC_CHANNELS.remoteChangeDevice, (_caller, rawId: unknown, raw: unknown) => {
		const id = z.string().max(64).parse(rawId);
		const { name, cameraIds, recordings, control } = changeDeviceInputSchema.parse(raw);
		const current = access.list().find((device) => device.id === id);
		if (!current) throw new Error(t("Aparelho não encontrado."));
		access.change(id, {
			...(name !== undefined && { name }),
			...(recordings !== undefined && { recordings }),
			...(control !== undefined && { control }),
			...(cameraIds !== undefined && {
				cameraIds: chosenForDevice(cameraIds, current.cameraIds, shared().map((camera) => camera.id)),
			}),
		});
		server?.sweep();
		changed();
	});
	void apply();

	return {
		watching: () => (server?.watching() ?? 0) > 0,
		keepAwake: () => read().keepAwake ?? "plugged",
		/** Locking the app or removing a camera must end the video at once. */
		sweep: () => server?.sweep(),
		/** Where the page is in the local network, if it is on. */
		address: async () => {
			const where = host ?? advertisement.hostname() ?? (await localAddresses())[0]?.address;
			return server && where ? `http://${where}:${port}` : null;
		},
		/** What `suspended` answers has changed. */
		apply,
		dispose() {
			disposed = true;
			clearInterval(timer);
			return apply();
		},
	};
}
export type RemoteAccess = ReturnType<typeof registerRemoteAccess>;
