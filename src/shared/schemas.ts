import { z } from "zod";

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

export const updatePreferencesInputSchema = z.object({
	autostart: z.boolean().optional(),
	defaultQuality: cameraQualitySchema.optional(),
});

export const cameraInputSchema = z.object({
	name: z.string().min(1),
	xaddrs: z.string().min(1),
	username: z.string(),
	password: z.string(),
	lowQualityUrl: z.string(),
	highQualityUrl: z.string(),
	enabled: z.boolean().optional(),
});

export const cameraLayoutTileSchema = z.object({
	id: z.string(),
	cameraId: z.string(),
	x: z.number().int().min(0),
	y: z.number().int().min(0),
	width: z.number().int().min(1),
	height: z.number().int().min(1),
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

export const storedCameraExportSchema = z.object({
	id: z.string(),
	name: z.string(),
	sourceType: z.enum(["rtsp", "onvif", "dvrip"]),
	xaddrs: z.string(),
	credentialsEncrypted: z.string(),
	lowQualitySource: z.string().nullable(),
	highQualitySource: z.string().nullable(),
	enabled: z.boolean(),
	fitMode: cameraFitModeSchema.optional().default("cover"),
	createdAt: z.string(),
	updatedAt: z.string(),
});

export const settingsExportSchema = z.object({
	cameras: z.array(storedCameraExportSchema),
	layouts: z.array(cameraLayoutSchema),
	selectedLayoutId: z.string().nullable(),
	exportedAt: z.string().optional(),
});
