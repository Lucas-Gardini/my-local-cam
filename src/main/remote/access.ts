import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

export const DAY = 24 * 60 * 60 * 1000;
const VALIDITY = 30 * DAY;
const CODE_VALIDITY = 5 * 60 * 1000;
const SAVE_EVERY = 60 * 60 * 1000;
const MAX_DEVICES = 50;
const TRIES_PER_ADDRESS = 5;
const TRIES_PER_CODE = 20;
// No 0/O or 1/I/L: the code may be typed with a TV remote.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export interface StoredDevice {
	id: string;
	name: string;
	/** SHA-256 of the access token. The token itself only exists in the device. */
	tokenHash: string;
	lastSeen: number;
	/** Absent sees every shared camera. */
	cameraIds?: string[];
	/** False may only watch live. */
	recordings?: boolean;
}
interface Dependencies {
	read(): StoredDevice[];
	write(devices: StoredDevice[]): void;
	now(): number;
	/** How long the access lasts without use. */
	validity?: number;
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Which devices may watch. Access lasts 30 days from the last use. */
export function createAccess({ read, write, now, validity = VALIDITY }: Dependencies) {
	let current: { code: string; expiresAt: number; failures: number } | null = null;
	let failures = new Map<string, { count: number; until: number }>();

	function list() {
		const devices = read();
		const valid = devices.filter((device) => now() - device.lastSeen <= validity);
		if (valid.length !== devices.length) write(valid);
		return valid;
	}
	function pairing() {
		if (current && now() > current.expiresAt) current = null;
		return current && { code: current.code, expiresAt: current.expiresAt };
	}
	function touch(id: string) {
		const devices = list();
		const device = devices.find((entry) => entry.id === id);
		if (device && now() - device.lastSeen > SAVE_EVERY)
			write(devices.map((entry) => (entry.id === id ? { ...entry, lastSeen: now() } : entry)));
	}

	return {
		list,
		pairing,
		touch,
		pair() {
			const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
			current = { code, expiresAt: now() + CODE_VALIDITY, failures: 0 };
			return { code, expiresAt: current.expiresAt };
		},
		cancel() {
			current = null;
		},
		/** Exchanges the one-time code for the device's own token. */
		redeem(typed: string, name: string, address: string): string | null {
			failures = new Map([...failures].filter(([, entry]) => entry.until > now()));
			const tries = failures.get(address)?.count ?? 0;
			const valid = pairing() !== null && current?.code === typed.replace(/[\s-]/g, "").toUpperCase();
			if (!valid || tries >= TRIES_PER_ADDRESS) {
				failures.set(address, { count: tries + 1, until: now() + CODE_VALIDITY });
				if (current && ++current.failures >= TRIES_PER_CODE) current = null;
				return null;
			}
			current = null;
			const token = randomBytes(32).toString("base64url");
			const names = new Set(list().map((entry) => entry.name));
			let own = name;
			for (let i = 2; names.has(own); i++) own = `${name} ${i}`;
			const device = { id: randomUUID(), name: own, tokenHash: digest(token), lastSeen: now() };
			write([...list(), device].slice(-MAX_DEVICES));
			return token;
		},
		/** Any use renews the 30 days. */
		device(token: string): StoredDevice | null {
			const hash = digest(token);
			const device = list().find((entry) => entry.tokenHash === hash) ?? null;
			if (device) touch(device.id);
			return device;
		},
		change(id: string, changes: Partial<Pick<StoredDevice, "name" | "cameraIds" | "recordings">>) {
			write(list().map((device) => (device.id === id ? { ...device, ...changes } : device)));
		},
		revoke(id: string) {
			write(list().filter((device) => device.id !== id));
		},
	};
}
export type Access = ReturnType<typeof createAccess>;
