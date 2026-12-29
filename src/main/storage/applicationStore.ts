import type { Language } from "@shared/i18n";
import { FLOATING_DEFAULTS, type StoredFloating } from "@shared/floating.types";
import type { StoredAutoBackup } from "../backup/autoBackup";
import type { FailedAttempts } from "../settings/unlockAttempts";
import type { RemoteKeepAwake } from "@shared/remote.types";
import type { StoredDevice } from "../remote/access";
import type { SavedMonitor } from "../monitors";
import type { HideFromCapture, OfflineAlerts, PanelPreferences, VisualPreferences } from "@shared/settings.types";
import { validateReferences } from "./references";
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

export interface StoredSettings extends VisualPreferences {
	/** Absent or null follows the system. */
	language?: Language | null;
	panel?: PanelPreferences;
	reopenMonitors?: boolean;
	monitors?: SavedMonitor[];
	/** Absent until the user answers the question. */
	hideFromCapture?: HideFromCapture;
	idleMinutes?: number;
	lockWithSystem?: boolean;
	/** Absent until the user answers the question. */
	updateCheck?: boolean;
	dismissedUpdate?: string;
	photoFolder?: string;
	autoBackup?: StoredAutoBackup;
	offlineAlerts?: OfflineAlerts;
	failedUnlocks?: FailedAttempts;
	autostart: boolean;
	defaultQuality: "high" | "low";
	unlockPasswordHash: string | null;
}

/** Machine-local, never in a backup. */
export interface StoredRemote {
	enabled: boolean;
	hostname?: string;
	preferredPort?: number;
	/** null until the user turns the access on for the first time. */
	cameraIds: string[] | null;
	devices: StoredDevice[];
	/** Absent is `plugged`. */
	keepAwake?: RemoteKeepAwake;
}

interface StoredSchema {
	remote: StoredRemote;
	cameras: PersistedCamera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	windowBounds?: WindowBounds;
	settings: StoredSettings;
	floating: StoredFloating;
}

export interface PlaintextSettingsExport {
	visual?: VisualPreferences;
	cameras: Camera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	exportedAt: string;
}

let revision = 0;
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
		floating: {
			enabled: false,
			toggleShortcut: "Control+Shift+F8",
			nextShortcut: "Control+Shift+F9",
			quality: "low",
			audio: false,
			cameraId: null,
			...FLOATING_DEFAULTS,
		},
		remote: { enabled: false, cameraIds: null, devices: [] },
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

	getCameraRevision() {
		return revision;
	},
	removeCamera(id: string) {
		const cameras = this.getCameras().filter((c) => c.id !== id);
		const layouts = this.getLayouts().map((l) => ({ ...l, tiles: l.tiles.filter((t) => t.cameraId !== id) }));
		this.importPlaintext({ cameras, layouts, selectedLayoutId: this.getSelectedLayoutId() });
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
		revision++;
	},

	getLayouts(): CameraLayout[] {
		return store.get("layouts");
	},
	setLayouts(layouts: CameraLayout[]): void {
		store.set("layouts", layouts);
	},
	onLayoutsChange(listener: () => void): void {
		store.onDidChange("layouts", listener);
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
	getRemote(): StoredRemote {
		return store.get("remote");
	},
	setRemote(remote: StoredRemote): void {
		store.set("remote", remote);
	},
	getFloating(): StoredFloating {
		return { ...FLOATING_DEFAULTS, ...store.get("floating") };
	},
	setFloating(floating: StoredFloating): void {
		store.set("floating", floating);
	},

	exportPlaintext(): PlaintextSettingsExport {
		const { defaultQuality, theme, adaptive, smallTilesInSd } = this.getSettings();
		return {
			visual: { defaultQuality, theme, adaptive, smallTilesInSd },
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
		visual?: VisualPreferences;
		cameras: Camera[];
		layouts: CameraLayout[];
		selectedLayoutId: string | null;
	}): void {
		ensureInitialized();
		validateReferences(data.cameras, data.layouts, data.selectedLayoutId);
		const protectedCameras = protectCameras(data.cameras);
		store.store = {
			...store.store,
			settings: { ...this.getSettings(), ...data.visual },
			cameras: protectedCameras,
			layouts: data.layouts,
			selectedLayoutId: data.selectedLayoutId,
		};
		cameraCache = cloneCameras(data.cameras);
		revision++;
	},

	decryptLegacyBackup(cameras: LegacyStoredCamera[]): Camera[] {
		return cameras.map((camera) => decryptLegacyCamera(camera, safeStorageCipher));
	},
};
