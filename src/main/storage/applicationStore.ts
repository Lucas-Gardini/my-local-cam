import Store from "electron-store";
import type { Camera } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import { persistedCameraSchema } from "@shared/schemas";
import {
	decryptLegacyCamera,
	encryptCamera,
	type LegacyStoredCamera,
	type PersistedCamera,
	prepareCameraMigration,
	type StoredCamera,
} from "./connectionStorage";
import { safeStorageCipher } from "./encryptionService";

export interface WindowBounds {
	x?: number;
	y?: number;
	width: number;
	height: number;
	maximized: boolean;
}

export interface StoredSettings {
	autostart: boolean;
	defaultQuality: "high" | "low";
	unlockPasswordHash: string | null;
}

interface StoredSchema {
	cameras: PersistedCamera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	windowBounds?: WindowBounds;
	settings: StoredSettings;
}

export interface PlaintextSettingsExport {
	cameras: Camera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	exportedAt: string;
}

let cameraCache: Camera[] | null = null;

const store = new Store<StoredSchema>({
	name: "mylocalcam",
	defaults: {
		cameras: [],
		layouts: [],
		selectedLayoutId: null,
		settings: {
			autostart: false,
			defaultQuality: "high",
			unlockPasswordHash: null,
		},
	},
});

function cloneCamera(camera: Camera): Camera {
	return { ...camera };
}

function cloneCameras(cameras: Camera[]): Camera[] {
	return cameras.map(cloneCamera);
}

function protectCameras(cameras: Camera[]): StoredCamera[] {
	return cameras.map((camera) => encryptCamera(camera, safeStorageCipher));
}

function ensureInitialized(): void {
	if (cameraCache === null) {
		applicationStore.initialize();
	}
}

export const applicationStore = {
	/**
	 * Decrypts the complete camera list and atomically migrates legacy entries.
	 * A single failure leaves the original file untouched and is fatal at boot.
	 */
	initialize(): void {
		if (cameraCache !== null) return;

		const persisted = persistedCameraSchema.array().parse(store.get("cameras"));
		const prepared = prepareCameraMigration(persisted, safeStorageCipher);
		if (prepared.needsCommit) {
			store.set("cameras", prepared.storedCameras);
		}
		cameraCache = cloneCameras(prepared.cameras);
	},

	getCameras(): Camera[] {
		ensureInitialized();
		return cloneCameras(cameraCache ?? []);
	},

	setCameras(cameras: Camera[]): void {
		ensureInitialized();
		const protectedCameras = protectCameras(cameras);
		store.set("cameras", protectedCameras);
		cameraCache = cloneCameras(cameras);
	},

	getLayouts(): CameraLayout[] {
		return store.get("layouts");
	},
	setLayouts(layouts: CameraLayout[]): void {
		store.set("layouts", layouts);
	},
	getSelectedLayoutId(): string | null {
		return store.get("selectedLayoutId");
	},
	setSelectedLayoutId(id: string | null): void {
		store.set("selectedLayoutId", id);
	},
	getWindowBounds(): WindowBounds | undefined {
		return store.get("windowBounds");
	},
	setWindowBounds(bounds: WindowBounds): void {
		store.set("windowBounds", bounds);
	},
	getSettings(): StoredSettings {
		return store.get("settings");
	},
	setSettings(settings: StoredSettings): void {
		store.set("settings", settings);
	},

	exportPlaintext(): PlaintextSettingsExport {
		return {
			cameras: this.getCameras(),
			layouts: this.getLayouts(),
			selectedLayoutId: this.getSelectedLayoutId(),
			exportedAt: new Date().toISOString(),
		};
	},

	/**
	 * Protects every camera before replacing the three backup-owned keys in a
	 * single electron-store write. Encryption/write failures keep current data.
	 */
	importPlaintext(data: {
		cameras: Camera[];
		layouts: CameraLayout[];
		selectedLayoutId: string | null;
	}): void {
		ensureInitialized();
		const protectedCameras = protectCameras(data.cameras);
		store.store = {
			...store.store,
			cameras: protectedCameras,
			layouts: data.layouts,
			selectedLayoutId: data.selectedLayoutId,
		};
		cameraCache = cloneCameras(data.cameras);
	},

	decryptLegacyBackup(cameras: LegacyStoredCamera[]): Camera[] {
		return cameras.map((camera) => decryptLegacyCamera(camera, safeStorageCipher));
	},
};
