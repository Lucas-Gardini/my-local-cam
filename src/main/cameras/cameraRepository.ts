import { randomBytes } from "node:crypto";
import type {
	Camera,
	CameraInput,
	CameraViewModel,
	ImportedCamera,
	ImportResult,
	ResolvedCamera,
} from "@shared/camera.types";
import { applicationStore } from "../storage/applicationStore";
import { resolveCameraSources } from "./cameraResolver";
import { slugify } from "./sourceUtils";

function makeCameraId(name: string): string {
	const suffix = randomBytes(2).toString("hex");
	const base = slugify(name) || "camera";
	return `${base}-${suffix}`;
}

function nowIso(): string {
	return new Date().toISOString();
}

function toImportedShape(input: CameraInput | Camera): ImportedCamera {
	const lowUrl = "lowQualityUrl" in input ? input.lowQualityUrl : (input.lowQualitySource ?? "");
	const highUrl =
		"highQualityUrl" in input ? input.highQualityUrl : (input.highQualitySource ?? "");
	return {
		name: input.name,
		xaddrs: input.xaddrs,
		username: input.username,
		password: input.password,
		low_quality_url: lowUrl,
		high_quality_url: highUrl,
	};
}

export function listCameras(): Camera[] {
	return applicationStore.getCameras();
}

export function toResolvedCamera(camera: Camera): ResolvedCamera | null {
	if (!camera.lowQualitySource || !camera.highQualitySource) return null;
	return {
		id: camera.id,
		name: camera.name,
		lowStreamName: `camera_${camera.id}_low`,
		highStreamName: `camera_${camera.id}_high`,
		lowSource: camera.lowQualitySource,
		highSource: camera.highQualitySource,
	};
}

export function toViewModel(camera: Camera): CameraViewModel {
	return {
		id: camera.id,
		name: camera.name,
		enabled: camera.enabled,
		lowStreamName: `camera_${camera.id}_low`,
		highStreamName: `camera_${camera.id}_high`,
	};
}

/** Resolved cameras for enabled entries with sources already known — feeds the go2rtc config. */
export function listResolvedCameras(): ResolvedCamera[] {
	return applicationStore
		.getCameras()
		.filter((camera) => camera.enabled)
		.map(toResolvedCamera)
		.filter((camera): camera is ResolvedCamera => camera !== null);
}

async function buildCamera(
	base: { id: string; createdAt: string; enabled: boolean },
	input: CameraInput | Camera,
): Promise<Camera> {
	const resolved = await resolveCameraSources(toImportedShape(input));
	return {
		id: base.id,
		name: input.name,
		sourceType: resolved.sourceType,
		xaddrs: input.xaddrs,
		username: input.username,
		password: input.password,
		lowQualitySource: resolved.lowSource,
		highQualitySource: resolved.highSource,
		enabled: base.enabled,
		createdAt: base.createdAt,
		updatedAt: nowIso(),
	};
}

export async function importCameras(imported: ImportedCamera[]): Promise<ImportResult> {
	const existing = applicationStore.getCameras();
	const result: ImportResult = { imported: 0, skipped: 0, errors: [] };
	const added: Camera[] = [];

	for (const camera of imported) {
		try {
			const timestamp = nowIso();
			const resolved = await buildCamera(
				{ id: makeCameraId(camera.name), createdAt: timestamp, enabled: true },
				{
					name: camera.name,
					xaddrs: camera.xaddrs,
					username: camera.username,
					password: camera.password,
					lowQualityUrl: camera.low_quality_url,
					highQualityUrl: camera.high_quality_url,
				},
			);
			added.push(resolved);
			result.imported += 1;
		} catch (error) {
			result.skipped += 1;
			result.errors.push({
				name: camera.name,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}

	applicationStore.setCameras([...existing, ...added]);
	return result;
}

export async function createCamera(input: CameraInput): Promise<Camera> {
	const timestamp = nowIso();
	const camera = await buildCamera(
		{ id: makeCameraId(input.name), createdAt: timestamp, enabled: input.enabled ?? true },
		input,
	);
	applicationStore.setCameras([...applicationStore.getCameras(), camera]);
	return camera;
}

export async function updateCamera(id: string, input: CameraInput): Promise<Camera> {
	const cameras = applicationStore.getCameras();
	const index = cameras.findIndex((camera) => camera.id === id);
	if (index === -1) {
		throw new Error(`Câmera "${id}" não encontrada.`);
	}

	const current = cameras[index];
	const updated = await buildCamera(
		{ id: current.id, createdAt: current.createdAt, enabled: input.enabled ?? current.enabled },
		input,
	);
	cameras[index] = updated;
	applicationStore.setCameras(cameras);
	return updated;
}

export function removeCamera(id: string): void {
	applicationStore.setCameras(applicationStore.getCameras().filter((camera) => camera.id !== id));
}

export async function reconnectCamera(id: string): Promise<Camera> {
	const cameras = applicationStore.getCameras();
	const index = cameras.findIndex((camera) => camera.id === id);
	if (index === -1) {
		throw new Error(`Câmera "${id}" não encontrada.`);
	}

	const current = cameras[index];
	const updated = await buildCamera(
		{ id: current.id, createdAt: current.createdAt, enabled: current.enabled },
		current,
	);
	cameras[index] = updated;
	applicationStore.setCameras(cameras);
	return updated;
}

export async function testCameraInput(
	input: CameraInput,
): Promise<{ ok: boolean; message: string }> {
	try {
		await resolveCameraSources(toImportedShape(input));
		return { ok: true, message: "Fonte resolvida com sucesso." };
	} catch (error) {
		return { ok: false, message: error instanceof Error ? error.message : String(error) };
	}
}
