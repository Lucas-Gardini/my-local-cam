import { join } from "node:path";
import { app } from "electron";
import Store from "electron-store";
import type { Host, KeyStore } from "./host";
import { safeStorageCipher } from "./storage/encryptionService";

export const electronHost = (): Host => ({
	dataFolder: app.getPath("userData"),
	resourcesFolder: app.isPackaged ? process.resourcesPath : join(process.cwd(), "resources"),
	cipher: safeStorageCipher,
	openStore: <T extends object>(defaults: T) =>
		new Store<Record<string, unknown>>({ name: "mylocalcam", defaults: defaults as Record<string, unknown> }) as unknown as KeyStore<T>,
});
