import { z } from "zod";
import { isShortcut } from "./shortcut";

// Also bundled in the renderer, whose CSP forbids the eval that Zod uses as a shortcut.
z.config({ jitless: true });

export const importedCameraSchema = z.object({
	name: z.string().min(1),
	xaddrs: z.string().min(1),
	username: z.string(),
	password: z.string(),
	low_quality_url: z.string().optional().default(""),
	high_quality_url: z.string().optional().default(""),
});

export const importedCameraListSchema = z.array(importedCameraSchema);

export const cameraQualitySchema = z.enum(["high", "low"]);
export const cameraFitModeSchema = z.enum(["cover", "contain"]);

const visualPreferences = z.object({
	adaptive: z.union([z.boolean(), z.literal("auto")]).optional(),
	theme: z.enum(["dark", "light"]).optional(),
	smallTilesInSd: z.boolean().optional(),
	defaultQuality: cameraQualitySchema.optional(),
});
export const updatePreferencesInputSchema = visualPreferences.extend({
	idleMinutes: z.number().int().min(0).max(1440).optional(),
	offlineAlerts: z
		.object({
			cameraIds: z.array(z.string().max(1024)).max(1000),
			minutes: z.number().int().min(1).max(60),
			back: z.boolean(),
		})
		.optional(),
	lockWithSystem: z.boolean().optional(),
	updateCheck: z.boolean().optional(),
	autostart: z.boolean().optional(),
	defaultQuality: cameraQualitySchema.optional(),
});

const shortcutSchema = z.string().max(64).refine(isShortcut, "Atalho inválido.");
export const updateFloatingInputSchema = z
	.object({
		enabled: z.boolean(),
		toggleShortcut: shortcutSchema,
		nextShortcut: shortcutSchema,
		quality: cameraQualitySchema,
		audio: z.boolean(),
	})
	.partial();

export const updateRemoteInputSchema = z
	.object({ enabled: z.boolean(), cameraIds: z.array(z.string().max(1024)).max(1000) })
	.partial();

export const cameraInputSchema = z
	.object({
		name: z.string().min(1),
		xaddrs: z.string(),
		authorizedRtspHost: z.string().max(255).optional(),
		username: z.string(),
		password: z.string(),
		lowQualityUrl: z.string(),
		highQualityUrl: z.string(),
		enabled: z.boolean().optional(),
	})
	.refine(
		(input) => Boolean(input.xaddrs.trim() || input.lowQualityUrl.trim() || input.highQualityUrl.trim()),
		"Informe o endereço da câmera ou uma URL RTSP.",
	);

export const dvrInputSchema = z.object({
	xaddrs: z.string().min(1).max(1024),
	username: z.string().max(255),
	password: z.string().max(4096),
	count: z.number().int().min(1).max(64),
});

export const cameraLayoutTileSchema = z.object({
	id: z.string(),
	cameraId: z.string(),
	x: z.number().int().min(0),
	y: z.number().int().min(0),
	width: z.number().int().min(1),
	height: z.number().int().min(1),
	quality: cameraQualitySchema.optional(),
});

export const cameraLayoutSchema = z.object({
	id: z.string(),
	name: z.string().min(1),
	columns: z.number().int().min(1),
	rowHeight: z.number().int().min(1),
	tiles: z.array(cameraLayoutTileSchema),
	createdAt: z.string(),
	updatedAt: z.string(),
});

export const createLayoutInputSchema = z.object({
	name: z.string().min(1),
	columns: z.number().int().min(1).optional(),
	rowHeight: z.number().int().min(1).optional(),
});

const cameraSourceTypeSchema = z.enum(["rtsp", "onvif", "dvrip"]);

export const storedCameraSchema = z
	.object({
		id: z.string(),
		name: z.string(),
		sourceType: cameraSourceTypeSchema,
		connectionEncrypted: z.string().min(1),
		enabled: z.boolean(),
		fitMode: cameraFitModeSchema.optional().default("cover"),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.passthrough();

export const legacyStoredCameraSchema = z.object({
	id: z.string(),
	name: z.string(),
	sourceType: cameraSourceTypeSchema,
	xaddrs: z.string(),
	credentialsEncrypted: z.string(),
	lowQualitySource: z.string().nullable(),
	highQualitySource: z.string().nullable(),
	enabled: z.boolean(),
	fitMode: cameraFitModeSchema.optional().default("cover"),
	createdAt: z.string(),
	updatedAt: z.string(),
});

export const persistedCameraSchema = z.union([storedCameraSchema, legacyStoredCameraSchema]);

export const plaintextBackupCameraSchema = z.object({
	id: z.string(),
	name: z.string(),
	sourceType: cameraSourceTypeSchema,
	xaddrs: z.string(),
	username: z.string(),
	password: z.string(),
	lowQualitySource: z.string().nullable(),
	highQualitySource: z.string().nullable(),
	enabled: z.boolean(),
	fitMode: cameraFitModeSchema.optional().default("cover"),
	createdAt: z.string(),
	updatedAt: z.string(),
});

const settingsBackupContentsSchema = z.object({
	visual: visualPreferences.optional(),
	cameras: z.array(plaintextBackupCameraSchema),
	layouts: z.array(cameraLayoutSchema),
	selectedLayoutId: z.string().nullable(),
	exportedAt: z.string().optional(),
});

export const settingsBackupSchema = settingsBackupContentsSchema.extend({
	format: z.literal("mylocalcam-backup"),
	version: z.literal(1),
});

/** Accepts the exact plaintext shape without a version header. */
export const equivalentSettingsBackupSchema = settingsBackupContentsSchema.and(
	z.object({
		format: z.never().optional(),
		version: z.never().optional(),
	}),
);

export const legacySettingsBackupSchema = z.object({
	cameras: z.array(legacyStoredCameraSchema),
	layouts: z.array(cameraLayoutSchema),
	selectedLayoutId: z.string().nullable(),
	exportedAt: z.string().optional(),
});
