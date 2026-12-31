import type { Language } from "@shared/i18n";
import { FLOATING_DEFAULTS, type StoredFloating } from "@shared/floating.types";
import type { StoredAutoBackup } from "../backup/autoBackup";
import type { FailedAttempts } from "../settings/unlockAttempts";
import type { RemoteKeepAwake } from "@shared/remote.types";
import type { StoredDevice } from "../remote/access";
import type { SavedMonitor } from "../monitors";
import type { HideFromCapture, OfflineAlerts, PanelPreferences, VisualPreferences } from "@shared/settings.types";
import { validateReferences } from "./references";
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
import { host, type KeyStore } from "../host";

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

/** What points to cameras and layouts, and so means nothing on the other side. */
interface SideSettings {
	selectedLayoutId: string | null;
	floating: StoredFloating;
	panel?: PanelPreferences;
	monitors?: SavedMonitor[];
}
/** The recording server this computer was paired with. Machine-local, never in a backup. */
export interface StoredServer {
	/** Only the user changes it. */
	active: boolean;
	name: string;
	address: string;
	port: number;
	certificate: string;
	/** Encrypted like the cameras. */
	token: string;
	/** Of the side that is not in use now. */
	other?: SideSettings;
}

interface StoredSchema {
	server?: StoredServer;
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

/** Opened with the first use: only then the program has said where. */
let opened: KeyStore<StoredSchema> | null = null;
function saved(): KeyStore<StoredSchema> {
	opened ??= host().openStore<StoredSchema>({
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
	});
	return opened;
}

function cloneCamera(camera: Camera): Camera {
	return { ...camera };
}

function cloneCameras(cameras: Camera[]): Camera[] {
	return cameras.map(cloneCamera);
}

function protectCameras(cameras: Camera[]): StoredCamera[] {
	return cameras.map((camera) => encryptCamera(camera, host().cipher));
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

		const persisted = persistedCameraSchema.array().parse(saved().get("cameras"));
		const prepared = prepareCameraMigration(persisted, host().cipher);
		if (prepared.needsCommit) {
			saved().set("cameras", prepared.storedCameras);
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
		saved().set("cameras", protectedCameras);
		cameraCache = cloneCameras(cameras);
		revision++;
	},

	getLayouts(): CameraLayout[] {
		return saved().get("layouts");
	},
	setLayouts(layouts: CameraLayout[]): void {
		saved().set("layouts", layouts);
	},
	onLayoutsChange(listener: () => void): void {
		saved().onDidChange("layouts", listener);
	},
	getSelectedLayoutId(): string | null {
		return saved().get("selectedLayoutId");
	},
	setSelectedLayoutId(id: string | null): void {
		saved().set("selectedLayoutId", id);
	},
	getWindowBounds(): WindowBounds | undefined {
		return saved().get("windowBounds");
	},
	setWindowBounds(bounds: WindowBounds): void {
		saved().set("windowBounds", bounds);
	},
	getSettings(): StoredSettings {
		return saved().get("settings");
	},
	setSettings(settings: StoredSettings): void {
		saved().set("settings", settings);
	},
	getRemote(): StoredRemote {
		return saved().get("remote");
	},
	setRemote(remote: StoredRemote): void {
		saved().set("remote", remote);
	},
	getServer(): StoredServer | undefined {
		return saved().get("server");
	},
	setServer(server: StoredServer | undefined): void {
		const { server: _previous, ...rest } = saved().store;
		saved().store = server ? { ...rest, server } : rest;
	},
	/** Between the cameras of this computer and the ones of the server, in a single write. */
	switchSide(active: boolean): void {
		const server = this.getServer();
		if (!server || server.active === active) return;
		const { panel, monitors, ...settings } = this.getSettings();
		const floating = this.getFloating();
		const now: SideSettings = { selectedLayoutId: this.getSelectedLayoutId(), floating, ...(panel && { panel }), ...(monitors && { monitors }) };
		// The first time, everything that points to a camera or a layout starts empty.
		const next: SideSettings = server.other ?? {
			selectedLayoutId: null,
			floating: { ...floating, enabled: false, cameraId: null, skip: [] },
			...(panel && { panel: { ...panel, layoutId: null } }),
			...(monitors && { monitors: monitors.map((monitor) => ({ ...monitor, layoutId: null })) }),
		};
		saved().store = {
			...saved().store,
			server: { ...server, active, other: now },
			selectedLayoutId: next.selectedLayoutId,
			floating: next.floating,
			settings: { ...settings, ...(next.panel && { panel: next.panel }), ...(next.monitors && { monitors: next.monitors }) },
		};
	},
	getFloating(): StoredFloating {
		return { ...FLOATING_DEFAULTS, ...saved().get("floating") };
	},
	setFloating(floating: StoredFloating): void {
		saved().set("floating", floating);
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
		saved().store = {
			...saved().store,
			settings: { ...this.getSettings(), ...data.visual },
			cameras: protectedCameras,
			layouts: data.layouts,
			selectedLayoutId: data.selectedLayoutId,
		};
		cameraCache = cloneCameras(data.cameras);
		revision++;
	},

	decryptLegacyBackup(cameras: LegacyStoredCamera[]): Camera[] {
		return cameras.map((camera) => decryptLegacyCamera(camera, host().cipher));
	},
};
