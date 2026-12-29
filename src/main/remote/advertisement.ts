import { REMOTE_NAME } from "@shared/remoteName";
import { newRemoteName } from "./mdns";

interface Dependencies {
	/** The one other devices reach, or undefined without a network. */
	address(): Promise<string | undefined>;
	/** Null when another computer has the name or the network did not answer. */
	announce(hostname: string, address: string, lost: () => void): Promise<(() => void) | null>;
	read(): string | undefined;
	save(hostname: string): void;
	changed(): void;
}
interface Active {
	hostname: string;
	address: string;
	close?: () => void;
}

/** Keeps the name of this computer in the network, one change at a time. */
export function createAdvertisement({ address, announce, read, save, changed }: Dependencies) {
	let current: Active | null = null;
	/** A new one at each start, so what was still being announced is dropped after a stop. */
	let session: object | null = null;
	let queue: Promise<unknown> = Promise.resolve();

	function drop() {
		current?.close?.();
		current = null;
	}
	function inTurn<T>(work: () => Promise<T>): Promise<T> {
		const result = queue.then(work);
		queue = result.catch(() => {});
		return result;
	}
	/** The name in use is left only after the new one is confirmed. */
	async function publish(hostname: string, ip: string): Promise<boolean> {
		const started = session;
		const next: Active = { hostname, address: ip };
		const close = await announce(hostname, ip, () => {
			if (current !== next) return;
			current = null;
			changed();
		});
		if (!close) return false;
		if (!started || session !== started) {
			close();
			return false;
		}
		drop();
		next.close = close;
		current = next;
		return true;
	}

	return {
		hostname: () => current?.hostname ?? null,
		start() {
			session ??= {};
		},
		stop() {
			session = null;
			drop();
		},
		refresh: () =>
			inTurn(async () => {
				const started = session;
				const ip = await address();
				if (!started || session !== started || current?.address === ip) return;
				drop();
				if (!ip) return;
				const stored = read();
				const hostname = stored && REMOTE_NAME.test(stored) ? stored : newRemoteName();
				if (hostname !== stored) save(hostname);
				await publish(hostname, ip);
			}),
		rename: (hostname: string) =>
			inTurn(async () => {
				if (!REMOTE_NAME.test(hostname)) return false;
				const started = session;
				const ip = await address();
				if (!started || session !== started || !ip) return false;
				if (current?.hostname === hostname && current.address === ip) return true;
				if (!(await publish(hostname, ip))) return false;
				save(hostname);
				return true;
			}),
	};
}
