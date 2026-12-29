import { t } from "@shared/i18n";
import type { Camera, CameraFitMode, CameraSourceType } from "@shared/camera.types";
import type { Orientation } from "@shared/orientation";

export interface ConnectionCipher {
	encrypt(plaintext: string): string;
	decrypt(encrypted: string): string;
}

export interface StoredCamera {
	id: string;
	name: string;
	sourceType: CameraSourceType;
	connectionEncrypted: string;
	enabled: boolean;
	fitMode?: CameraFitMode;
	orientation?: Orientation;
	createdAt: string;
	updatedAt: string;
}

export interface LegacyStoredCamera {
	id: string;
	name: string;
	sourceType: CameraSourceType;
	xaddrs: string;
	credentialsEncrypted: string;
	lowQualitySource: string | null;
	highQualitySource: string | null;
	enabled: boolean;
	fitMode?: CameraFitMode;
	createdAt: string;
	updatedAt: string;
}

export type PersistedCamera = StoredCamera | LegacyStoredCamera;

interface CameraConnection {
	xaddrs: string;
	username: string;
	password: string;
	lowQualitySource: string | null;
	highQualitySource: string | null;
	deviceId?: string;
}

interface LegacyCredentials {
	username: string;
	password: string;
}

export interface PreparedCameraMigration {
	cameras: Camera[];
	storedCameras: StoredCamera[];
	needsCommit: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	if (typeof value !== "string") {
		throw new Error(t("Campo protegido inválido: {0}.", key));
	}
	return value;
}

function requireNullableString(record: Record<string, unknown>, key: string): string | null {
	const value = record[key];
	if (typeof value !== "string" && value !== null) {
		throw new Error(t("Campo protegido inválido: {0}.", key));
	}
	return value;
}

function parseJsonRecord(json: string): Record<string, unknown> {
	const parsed: unknown = JSON.parse(json);
	if (!isRecord(parsed)) {
		throw new Error(t("Conteúdo protegido inválido."));
	}
	return parsed;
}

function parseConnection(json: string): CameraConnection {
	const parsed = parseJsonRecord(json);
	return {
		xaddrs: requireString(parsed, "xaddrs"),
		username: requireString(parsed, "username"),
		password: requireString(parsed, "password"),
		lowQualitySource: requireNullableString(parsed, "lowQualitySource"),
		highQualitySource: requireNullableString(parsed, "highQualitySource"),
		...(typeof parsed.deviceId === "string" && { deviceId: parsed.deviceId }),
	};
}

function parseLegacyCredentials(json: string): LegacyCredentials {
	const parsed = parseJsonRecord(json);
	return {
		username: requireString(parsed, "username"),
		password: requireString(parsed, "password"),
	};
}

function metadataFrom(camera: Camera): Omit<StoredCamera, "connectionEncrypted"> {
	return {
		id: camera.id,
		name: camera.name,
		sourceType: camera.sourceType,
		enabled: camera.enabled,
		fitMode: camera.fitMode,
		...(camera.orientation && { orientation: camera.orientation }),
		createdAt: camera.createdAt,
		updatedAt: camera.updatedAt,
	};
}

export function encryptCamera(camera: Camera, cipher: ConnectionCipher): StoredCamera {
	const connection: CameraConnection = {
		xaddrs: camera.xaddrs,
		username: camera.username,
		password: camera.password,
		lowQualitySource: camera.lowQualitySource,
		highQualitySource: camera.highQualitySource,
		...(camera.deviceId && { deviceId: camera.deviceId }),
	};
	return {
		...metadataFrom(camera),
		connectionEncrypted: cipher.encrypt(JSON.stringify(connection)),
	};
}

export function decryptStoredCamera(stored: StoredCamera, cipher: ConnectionCipher): Camera {
	const connection = parseConnection(cipher.decrypt(stored.connectionEncrypted));
	return {
		id: stored.id,
		name: stored.name,
		sourceType: stored.sourceType,
		...connection,
		enabled: stored.enabled,
		fitMode: stored.fitMode ?? "cover",
		...(stored.orientation && { orientation: stored.orientation }),
		createdAt: stored.createdAt,
		updatedAt: stored.updatedAt,
	};
}

export function decryptLegacyCamera(stored: LegacyStoredCamera, cipher: ConnectionCipher): Camera {
	const credentials = parseLegacyCredentials(cipher.decrypt(stored.credentialsEncrypted));
	return {
		id: stored.id,
		name: stored.name,
		sourceType: stored.sourceType,
		xaddrs: stored.xaddrs,
		...credentials,
		lowQualitySource: stored.lowQualitySource,
		highQualitySource: stored.highQualitySource,
		enabled: stored.enabled,
		fitMode: stored.fitMode ?? "cover",
		createdAt: stored.createdAt,
		updatedAt: stored.updatedAt,
	};
}

export function isStoredCamera(camera: PersistedCamera): camera is StoredCamera {
	return "connectionEncrypted" in camera;
}

/**
 * Decrypts every entry before producing a migration. The caller must only
 * commit `storedCameras` after this function returns, keeping failures atomic.
 */
export function prepareCameraMigration(
	persisted: PersistedCamera[],
	cipher: ConnectionCipher,
): PreparedCameraMigration {
	const needsCommit = persisted.some(
		(camera) =>
			!isStoredCamera(camera) ||
			"xaddrs" in camera ||
			"username" in camera ||
			"password" in camera ||
			"credentialsEncrypted" in camera ||
			"lowQualitySource" in camera ||
			"highQualitySource" in camera,
	);
	const cameras = persisted.map((camera) =>
		isStoredCamera(camera)
			? decryptStoredCamera(camera, cipher)
			: decryptLegacyCamera(camera, cipher),
	);
	const storedCameras = needsCommit
		? cameras.map((camera) => encryptCamera(camera, cipher))
		: persisted.filter(isStoredCamera);
	return {
		cameras,
		storedCameras,
		needsCommit,
	};
}
