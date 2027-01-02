import { chmod, rm } from "node:fs/promises";
import type { Access, StoredDevice } from "../../main/remote/access";
import { outsideAssets, pageAssets } from "../../main/remote/assets";
import { createRemoteServer, type Direct, type Recordings, type RemoteServer, type SharedCamera } from "../../main/remote/server";
import type { RemoteLayout } from "../../main/remote/shared";
import type { Control } from "../../main/remote/control";
import type { Admit } from "../../main/remote/upstream";
import { addressOf } from "../control";

/** What may be shown to who was granted access. */
export interface Shown {
	/** Every camera there is, also the paused ones. */
	known(): string[];
	cameras(device: StoredDevice): SharedCamera[];
	layouts(allowed: SharedCamera[]): RemoteLayout[];
	/** Only for the devices with the permission. */
	recordings?: Recordings;
	admit?: Admit;
	/** Moving and speaking, for the phones with that permission. */
	control?: Control;
	bridgeUrl(): string;
	/** The page in the local network, for when the internet fails. */
	local(): string | null;
}
interface Dependencies extends Omit<Shown, "known"> {
	name: string;
	access: Access;
	direct?: Direct;
	changed(): void;
}

/** Who comes from the internet enters here, never by the door of the local network. Live video and, for who was allowed, what was recorded. */
export function createEntry({ name, ...deps }: Dependencies): RemoteServer {
	const server = createRemoteServer({
		...deps,
		isLocked: () => false,
		assets: { ...pageAssets, ...outsideAssets },
		entrance: { name, maxAge: 14 * 24 * 60 * 60, watchers: 3, highPerDevice: 1, filesPerDevice: 6, cutEvery: 30_000 },
	});
	return {
		...server,
		async listenAt(socket) {
			if (process.platform !== "win32") await rm(socket, { force: true });
			// Its folder is already closed to others. Changing the umask would reach the files being recorded.
			await server.listenAt(addressOf(socket));
			if (process.platform !== "win32") await chmod(socket, 0o600);
		},
	};
}
