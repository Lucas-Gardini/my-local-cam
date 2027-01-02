import { t } from "./i18n";
import { z } from "zod";
import { FLOATING_ROTATIONS, MAX_TOGETHER, MIN_OPACITY } from "./floating.types";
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
export const orientationSchema = z.object({
	rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
	mirrored: z.boolean(),
});

const visualPreferences = z.object({
	adaptive: z.union([z.boolean(), z.literal("auto")]).optional(),
	theme: z.enum(["dark", "light"]).optional(),
	smallTilesInSd: z.boolean().optional(),
	defaultQuality: cameraQualitySchema.optional(),
});
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
export const offlineAlertsSchema = z.object({
	cameraIds: z.array(z.string().max(1024)).max(1000),
	minutes: z.number().int().min(1).max(60),
	back: z.boolean(),
});
export const updatePreferencesInputSchema = visualPreferences.extend({
	/** Absent follows the system. */
	language: z.enum(["pt", "en"]).nullable().optional(),
	idleMinutes: z.number().int().min(0).max(1440).optional(),
	offlineAlerts: offlineAlertsSchema.optional(),
	panel: z
		.object({
			fullscreen: z.boolean(),
			layoutId: z.string().max(1024).nullable(),
			keepAwake: z.boolean(),
			sleepFrom: timeSchema,
			sleepTo: timeSchema,
		})
		.optional(),
	reopenMonitors: z.boolean().optional(),
	hideFromCapture: z.object({ main: z.boolean(), floating: z.boolean() }).optional(),
	lockWithSystem: z.boolean().optional(),
	updateCheck: z.boolean().optional(),
	autostart: z.boolean().optional(),
	defaultQuality: cameraQualitySchema.optional(),
});

const shortcutSchema = z.string().max(64).refine(isShortcut, { error: () => t("Atalho inválido.") });
export const updateFloatingInputSchema = z
	.object({
		enabled: z.boolean(),
		toggleShortcut: shortcutSchema,
		nextShortcut: shortcutSchema,
		quality: cameraQualitySchema,
		audio: z.boolean(),
		skip: z.array(z.string().max(1024)).max(1000),
		together: z.number().int().min(1).max(MAX_TOGETHER),
		rotation: z.number().refine((seconds) => FLOATING_ROTATIONS.includes(seconds)),
		opacity: z.number().int().min(MIN_OPACITY).max(100),
	})
	.partial();

export const changeDeviceInputSchema = z
	.object({
		name: z
			.string()
			.trim()
			.min(1)
			.max(40)
			.regex(/^\P{Cc}+$/u),
		cameraIds: z.array(z.string().max(1024)).max(1000).nullable(),
		recordings: z.boolean(),
		control: z.boolean(),
	})
	.partial();

/** From the internet there is no "every camera": each one is chosen. */
export const outsideCamerasSchema = z.array(z.string().max(1024)).max(1000);
export const outsidePermissionsSchema = z.strictObject({ recordings: z.boolean(), control: z.boolean() }).partial();
export const changeOutsideDeviceSchema = outsidePermissionsSchema
	.extend({ name: changeDeviceInputSchema.shape.name.unwrap(), cameraIds: outsideCamerasSchema })
	.partial();

export const updateRemoteInputSchema = z
	.object({
		enabled: z.boolean(),
		cameraIds: z.array(z.string().max(1024)).max(1000),
		keepAwake: z.enum(["plugged", "always", "never"]),
	})
	.partial();

const speedSchema = z.number().min(-1).max(1);
export const ptzMoveSchema = z
	.object({ x: speedSchema, y: speedSchema, zoom: speedSchema })
	.refine(({ x, y, zoom }) => x || y || zoom, { error: () => t("Movimento vazio.") });

export const ptzPositionNameSchema = z
	.string()
	.trim()
	.min(1)
	.max(64)
	.regex(/^\P{Cc}+$/u);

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
		{ error: () => t("Informe o endereço da câmera ou uma URL de vídeo.") },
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

const cameraSourceTypeSchema = z.enum(["rtsp", "onvif", "dvrip", "http", "tapo", "usb"]);

export const storedCameraSchema = z
	.object({
		id: z.string(),
		name: z.string(),
		sourceType: cameraSourceTypeSchema,
		connectionEncrypted: z.string().min(1),
		enabled: z.boolean(),
		fitMode: cameraFitModeSchema.optional().default("cover"),
		// Only how the picture looks: a bad value must not keep the app from opening.
		orientation: orientationSchema.optional().catch(undefined),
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
	orientation: orientationSchema.optional(),
	deviceId: z.string().max(256).optional(),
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

const failureReasonSchema = z.enum(["authentication", "timeout", "unavailable", "unsupported-codec", "unknown"]);
export const cameraReportsSchema = z
	.array(
		z.object({
			cameraId: z.string().max(1024),
			on: z.boolean(),
			downFor: z.number().nonnegative().transform(Math.round),
			reason: failureReasonSchema.nullable(),
		}),
	)
	.max(1000);

const measure = z.number().nonnegative().nullable();
/** What goes to a file the user may share: nothing that could hold a name fits in it. */
export const reportExtrasSchema = z.object({
	streams: z.array(
		z.object({
			mode: z.enum(["WebRTC", "MSE", "JPEG"]),
			codec: z
				.string()
				.regex(/^[\w.]{1,12}$/)
				.nullable(),
			fps: measure,
			mbps: measure,
			dropped: measure,
			hardware: z.boolean().nullable(),
		}),
	),
	log: z.boolean(),
});
