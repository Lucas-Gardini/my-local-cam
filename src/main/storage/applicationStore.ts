import Store from "electron-store";
import type { Camera, CameraFitMode } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import { decryptCredentials, encryptCredentials } from "./encryptionService";

export interface WindowBounds {
	x?: number;
	y?: number;
	width: number;
	height: number;
	maximized: boolean;
}

export interface StoredCamera {
	id: string;
	name: string;
	sourceType: Camera["sourceType"];
	xaddrs: string;
	credentialsEncrypted: string;
	lowQualitySource: string | null;
	highQualitySource: string | null;
	enabled: boolean;
	/** Optional while reading stores/backups created before per-camera fit modes existed. */
	fitMode?: CameraFitMode;
	createdAt: string;
	updatedAt: string;
}

export interface StoredSettings {
	autostart: boolean;
	defaultQuality: "high" | "low";
	unlockPasswordHash: string | null;
}

interface StoredSchema {
	cameras: StoredCamera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	windowBounds?: WindowBounds;
	settings: StoredSettings;
}

export interface StoredSettingsExport {
	cameras: StoredCamera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	exportedAt: string;
}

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

function toStoredCamera(camera: Camera): StoredCamera {
	const { username, password, ...rest } = camera;
	return {
		...rest,
		credentialsEncrypted: encryptCredentials(username, password),
	};
}

function fromStoredCamera(stored: StoredCamera): Camera {
	const { credentialsEncrypted, fitMode = "cover", ...rest } = stored;
	const { username, password } = decryptCredentials(credentialsEncrypted);
	return { ...rest, username, password, fitMode };
}

export const applicationStore = {
	getCameras(): Camera[] {
		const cameras: Camera[] = [];
		for (const stored of store.get("cameras")) {
			try {
				cameras.push(fromStoredCamera(stored));
			} catch {
				// Credentials that can't be decrypted (e.g. a settings backup
				// imported from a different Windows account/machine — safeStorage
				// keys are tied to the OS user) shouldn't break every other camera.
			}
		}
		return cameras;
	},
	setCameras(cameras: Camera[]): void {
		store.set(
			"cameras",
			cameras.map(toStoredCamera),
		);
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

	/** Raw dump for backup/restore — camera credentials stay safeStorage-encrypted, never decrypted here. */
	exportRaw(): StoredSettingsExport {
		return {
			cameras: store.get("cameras"),
			layouts: store.get("layouts"),
			selectedLayoutId: store.get("selectedLayoutId"),
			exportedAt: new Date().toISOString(),
		};
	},
	importRaw(data: { cameras: StoredCamera[]; layouts: CameraLayout[]; selectedLayoutId: string | null }): void {
		store.set("cameras", data.cameras);
		store.set("layouts", data.layouts);
		store.set("selectedLayoutId", data.selectedLayoutId);
	},
};
