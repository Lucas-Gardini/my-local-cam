import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { ConnectionCipher } from "../main/storage/connectionStorage";
import { readIfAny, writeAtomic } from "./files";

const SIZE = 32;
const IV = 12;
const TAG = 16;

/**
 * Nobody types a password when the power comes back, so the key stays in the server. It protects a copy
 * of the data file, not the stolen machine. `needed`: something saved can only be opened with it.
 */
export function openCipher(file: string, needed: boolean): ConnectionCipher {
	let key = readIfAny(file);
	if (key ? key.length !== SIZE : needed)
		throw new Error("A chave que abre as conexões das câmeras sumiu ou está danificada. Nada foi alterado.");
	if (!key) {
		key = randomBytes(SIZE);
		writeAtomic(file, key);
	}
	const secret = key;
	return {
		encrypt(text) {
			const iv = randomBytes(IV);
			const cipher = createCipheriv("aes-256-gcm", secret, iv);
			const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
			return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
		},
		decrypt(text) {
			const all = Buffer.from(text, "base64");
			const cipher = createDecipheriv("aes-256-gcm", secret, all.subarray(0, IV), { authTagLength: TAG });
			cipher.setAuthTag(all.subarray(IV, IV + TAG));
			return Buffer.concat([cipher.update(all.subarray(IV + TAG)), cipher.final()]).toString("utf8");
		},
	};
}
