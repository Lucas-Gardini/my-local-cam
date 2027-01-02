import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { isIPv6 } from "node:net";

export const DAY = 24 * 60 * 60 * 1000;
const VALIDITY = 30 * DAY;
const CODE_VALIDITY = 5 * 60 * 1000;
const SAVE_EVERY = 60 * 60 * 1000;
/** For a list with the time and the address of the last use. */
const SAVE_PLACE_EVERY = 5 * 60 * 1000;
const MAX_DEVICES = 50;
const TRIES_PER_ADDRESS = 5;
const TRIES_PER_CODE = 20;
/** Who invents addresses must not fill the memory. */
const MAX_FAILURES = 2000;
const CLEAN_EVERY = 60 * 1000;
// No 0/O or 1/I/L: the code may be typed with a TV remote.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** What a device may do besides watching live. */
export interface Permissions {
	/** Watch what was recorded. Absent is yes in the local network, and no for who comes from the internet. */
	recordings?: boolean;
	/** Move the cameras and speak through them. Only when it is exactly true, anywhere. */
	control?: boolean;
}
export interface StoredDevice extends Permissions {
	id: string;
	name: string;
	/** SHA-256 of the access token. The token itself only exists in the device. */
	tokenHash: string;
	lastSeen: number;
	/** Absent sees every shared camera. */
	cameraIds?: string[];
	/** Only of who comes from the internet. */
	lastAddress?: string;
}
/** What the device that uses the code may see and do. */
type Grant = Pick<StoredDevice, "cameraIds" | keyof Permissions>;
interface Dependencies {
	read(): StoredDevice[];
	write(devices: StoredDevice[]): void;
	now(): number;
	/** How long the access lasts without use. */
	validity?: number;
	codeValidity?: number;
	/** Wrong codes, from any address, until the right one is cancelled. */
	triesPerCode?: number;
	/** Whether to remember where each device was last seen. */
	keepAddress?: boolean;
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** An IPv6 home or phone has a whole /64 to choose from, and counts as one. */
function networkOf(address: string): string {
	const ip = address.replace(/^::ffff:(?=\d+\.)/i, "");
	if (!isIPv6(ip)) return ip;
	// The URL writes it in a single way: small letters and no zeros in front.
	const [start, end] = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1).split("::");
	const left = start ? start.split(":") : [];
	const right = end ? end.split(":") : [];
	const groups = end === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
	return groups.slice(0, 4).join(":");
}

/** Which devices may watch. Access lasts 30 days from the last use. */
export function createAccess({
	read,
	write,
	now,
	validity = VALIDITY,
	codeValidity = CODE_VALIDITY,
	triesPerCode = TRIES_PER_CODE,
	keepAddress = false,
}: Dependencies) {
	let current: { code: string; expiresAt: number; failures: number; grant: Grant } | null = null;
	const failures = new Map<string, { count: number; until: number }>();
	let cleanAt = 0;
	/** The last use of each device, which goes to the disk only now and then. */
	const seen = new Map<string, Pick<StoredDevice, "lastSeen" | "lastAddress">>();
	const saveEvery = keepAddress ? SAVE_PLACE_EVERY : SAVE_EVERY;
	let saveAt = 0;

	/** A disk that refuses must not end the video, nor the recording that runs beside it. */
	function saveQuietly(devices: StoredDevice[]) {
		if (now() < saveAt) return;
		try {
			write(devices);
		} catch {
			saveAt = now() + saveEvery;
		}
	}
	function list() {
		const devices = read().map((device) => ({ ...device, ...seen.get(device.id) }));
		const valid = devices.filter((device) => now() - device.lastSeen <= validity);
		if (valid.length !== devices.length) saveQuietly(valid);
		return valid;
	}
	function failuresOf(network: string): number {
		const entry = failures.get(network);
		return entry && entry.until > now() ? entry.count : 0;
	}
	function failed(network: string) {
		if (now() >= cleanAt) {
			cleanAt = now() + CLEAN_EVERY;
			for (const [key, { until }] of failures) if (until <= now()) failures.delete(key);
		}
		const count = failuresOf(network) + 1;
		failures.delete(network);
		// The oldest comes first.
		if (failures.size >= MAX_FAILURES) failures.delete(failures.keys().next().value ?? "");
		failures.set(network, { count, until: now() + codeValidity });
	}
	function pairing() {
		if (current && now() > current.expiresAt) current = null;
		return current && { code: current.code, expiresAt: current.expiresAt };
	}
	const place = (address?: string) => (keepAddress && address ? { lastAddress: address } : {});
	function touch(id: string, address?: string) {
		if (!list().some((entry) => entry.id === id)) return;
		const saved = read().find((entry) => entry.id === id);
		seen.set(id, { ...seen.get(id), lastSeen: now(), ...place(address) });
		if (saved && now() - saved.lastSeen > saveEvery) saveQuietly(list());
	}

	return {
		list,
		pairing,
		touch,
		pair(grant: Grant = {}) {
			const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
			current = { code, expiresAt: now() + codeValidity, failures: 0, grant };
			return { code, expiresAt: current.expiresAt };
		},
		cancel() {
			current = null;
		},
		/** Too many wrong codes from there. Insisting does not make it longer. */
		mustWait: (address: string) => failuresOf(networkOf(address)) >= TRIES_PER_ADDRESS,
		/** Exchanges the one-time code for the device's own token. */
		redeem(typed: string, name: string, address: string): string | null {
			const network = networkOf(address);
			const blocked = failuresOf(network) >= TRIES_PER_ADDRESS;
			const waiting = pairing() && current;
			if (waiting?.code !== typed.replace(/[\s-]/g, "").toUpperCase() || blocked) {
				if (!blocked) failed(network);
				if (current && ++current.failures >= triesPerCode) current = null;
				return null;
			}
			const token = randomBytes(32).toString("base64url");
			const names = new Set(list().map((entry) => entry.name));
			let own = name;
			for (let i = 2; names.has(own); i++) own = `${name} ${i}`;
			const device = { id: randomUUID(), name: own, tokenHash: digest(token), lastSeen: now(), ...waiting.grant, ...place(address) };
			write([...list(), device].slice(-MAX_DEVICES));
			// Only now: if the disk refuses, the code goes on waiting.
			current = null;
			return token;
		},
		/** Any use renews the time. */
		device(token: string, address?: string): StoredDevice | null {
			const hash = digest(token);
			const device = list().find((entry) => entry.tokenHash === hash) ?? null;
			if (device) touch(device.id, address);
			return device;
		},
		change(id: string, changes: Partial<Pick<StoredDevice, "name"> & Grant>) {
			write(list().map((device) => (device.id === id ? { ...device, ...changes } : device)));
		},
		revoke(id: string) {
			write(list().filter((device) => device.id !== id));
		},
	};
}
export type Access = ReturnType<typeof createAccess>;
