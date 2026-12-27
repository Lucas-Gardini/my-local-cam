import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const KEY_LENGTH = 64;
/** Runs outside the main thread, so the windows keep responding. */
const derive = promisify<string, Buffer, number, Buffer>(scrypt);

/** Never store or log the plaintext password — only this salted hash. */
export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const derived = await derive(password, salt, KEY_LENGTH);
	return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const [saltHex, hashHex] = stored.split(":");
	if (!saltHex || !hashHex) return false;

	const salt = Buffer.from(saltHex, "hex");
	const expected = Buffer.from(hashHex, "hex");
	const actual = await derive(password, salt, KEY_LENGTH);

	if (actual.length !== expected.length) return false;
	return timingSafeEqual(actual, expected);
}
