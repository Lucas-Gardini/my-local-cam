interface Storage {
	isEncryptionAvailable(): boolean;
	setUsePlainTextEncryption(on: boolean): void;
}
let protection: "protected" | "weak" = "protected";
export const hasWeakStorage = () => protection === "weak";

/**
 * Linux desktops without a password vault still get to use the app, with a warning:
 * Electron then encrypts with a fixed key, which only hides the data from a casual look.
 */
export function prepareVault(storage: Storage, platform = process.platform) {
	protection = "protected";
	if (platform === "linux" && !storage.isEncryptionAvailable()) {
		storage.setUsePlainTextEncryption(true);
		protection = "weak";
	}
	return protection;
}
