import { t } from "@shared/i18n";
import { safeStorage } from "electron";
import type { ConnectionCipher } from "./connectionStorage";

function ensureEncryptionAvailable(): void {
	if (!safeStorage.isEncryptionAvailable()) {
		throw new Error(t("A proteção de dados do sistema não está disponível."));
	}
}

export const safeStorageCipher: ConnectionCipher = {
	encrypt(plaintext: string): string {
		ensureEncryptionAvailable();
		return safeStorage.encryptString(plaintext).toString("base64");
	},
	decrypt(encrypted: string): string {
		ensureEncryptionAvailable();
		return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
	},
};
