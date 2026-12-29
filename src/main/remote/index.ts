import { t } from "@shared/i18n";
import type { RemoteState } from "@shared/remote.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { changeDeviceInputSchema, updateRemoteInputSchema } from "@shared/schemas";
import { z } from "zod";
import { go2rtcBaseUrl } from "../bridge/go2rtcService";
import { listCameras, toViewModel } from "../cameras/cameraRepository";
import { guarded, isLocked } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { applicationStore } from "../storage/applicationStore";
import { createAccess } from "./access";
import { localAddresses } from "./address";
import { pageAssets } from "./assets";
import { announceRemote, newRemoteName, REMOTE_NAME } from "./mdns";
import { allowedCameras, chosenCameras, chosenForDevice, remoteLayouts } from "./shared";
import { createRemoteServer, type RemoteServer } from "./server";

const PORTS = [8377, 8378, 8379, 8380, 8381];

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
	let advertised: { address: string; hostname: string; close: () => void } | null = null;
	let refreshing = false;

	async function refreshAdvertisement() {
		if (refreshing || !server) return;
		refreshing = true;
		const currentServer = server;
		try {
			const address = (await localAddresses())[0]?.address;
			if (server !== currentServer || advertised?.address === address) return;
			advertised?.close();
			advertised = null;
			if (!address) return;
			const stored = read().hostname;
			const hostname = stored && REMOTE_NAME.test(stored) ? stored : newRemoteName();
			if (hostname !== stored) applicationStore.setRemote({ ...read(), hostname });
			const close = await announceRemote(hostname, address, () => {
				if (advertised?.address !== address) return;
				advertised = null;
				changed();
			});
			if (server !== currentServer) close?.();
			else if (close) advertised = { address, hostname, close };
		} finally {
			refreshing = false;
		}
	}
	const timer = setInterval(() => {
		server?.sweep();
		if (++ticks % 3 === 0) server?.heartbeat();
		const hostname = advertised?.hostname;
		void refreshAdvertisement().then(() => {
			if (hostname !== advertised?.hostname) changed();
		}).catch(() => {});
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
				advertised?.close();
				advertised = null;
				await closing.close();
			}
			if (!on) error = false;
			if (!on || server) return;
			const next = createRemoteServer({
				access,
				cameras: (device) => allowedCameras(shared(), device),
				layouts: (allowed) => remoteLayouts(applicationStore.getLayouts(), allowed),
				isLocked,
				changed,
				bridgeUrl: () => go2rtcBaseUrl().replace(/^http/, "ws"),
				assets: pageAssets,
				hostname: () => advertised?.hostname ?? null,
			});
			try {
				const preferred = read().preferredPort;
				const orderedPorts = preferred && PORTS.includes(preferred)
					? [preferred, ...PORTS.filter((candidate) => candidate !== preferred)]
					: PORTS;
				port = await next.listen(orderedPorts);
				server = next;
				if (preferred !== orderedPorts[0]) {
					applicationStore.setRemote({ ...read(), preferredPort: port });
				}
				error = false;
			} catch {
				error = true;
			}
			await refreshAdvertisement().catch(() => {});
		});
		return queue;
	}

	async function state(): Promise<RemoteState> {
		const listed = shared().map((camera) => camera.id);
		return {
			enabled: read().enabled,
			keepAwake: read().keepAwake ?? "plugged",
			port,
			error,
			hostname: advertised?.hostname ?? null,
			addresses: await localAddresses(),
			cameraIds: listed,
			devices: access.list().map(({ id, name, lastSeen, cameraIds }) => {
				const watching = server?.isWatching(id) ?? false;
				return { id, name, lastSeen, watching, cameraIds: cameraIds?.filter((camera) => listed.includes(camera)) ?? null };
			}),
			pairing: access.pairing(),
		};
	}

	guarded.handle(IPC_CHANNELS.remoteState, state);
	guarded.handle(IPC_CHANNELS.remoteUpdate, async (_event, raw: unknown) => {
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
	guarded.handle(IPC_CHANNELS.remotePair, () => {
		if (!server) throw new Error(t("Acesso desligado."));
		access.pair();
		changed();
	});
	guarded.handle(IPC_CHANNELS.remoteRevoke, (_event, id: unknown) => {
		access.revoke(z.string().max(64).parse(id));
		server?.sweep();
		changed();
	});
	guarded.handle(IPC_CHANNELS.remoteChangeDevice, (_event, rawId: unknown, raw: unknown) => {
		const id = z.string().max(64).parse(rawId);
		const { name, cameraIds } = changeDeviceInputSchema.parse(raw);
		const current = access.list().find((device) => device.id === id);
		if (!current) throw new Error(t("Aparelho não encontrado."));
		access.change(id, {
			...(name !== undefined && { name }),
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
		dispose() {
			disposed = true;
			clearInterval(timer);
			return apply();
		},
	};
}
export type RemoteAccess = ReturnType<typeof registerRemoteAccess>;
