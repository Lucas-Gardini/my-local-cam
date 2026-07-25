import { safeStorage } from "electron";

export interface DecryptedCredentials {
	username: string;
	password: string;
}

export function encryptCredentials(username: string, password: string): string {
	if (!safeStorage.isEncryptionAvailable()) {
		throw new Error("Criptografia de credenciais indisponível neste sistema.");
	}
	return safeStorage.encryptString(JSON.stringify({ username, password })).toString("base64");
}

export function decryptCredentials(encrypted: string): DecryptedCredentials {
	const buffer = Buffer.from(encrypted, "base64");
	const json = safeStorage.decryptString(buffer);
	return JSON.parse(json) as DecryptedCredentials;
}
