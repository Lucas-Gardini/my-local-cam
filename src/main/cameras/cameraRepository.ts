import { randomBytes } from "node:crypto";
import type {
	Camera,
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraViewModel,
	ImportedCamera,
	ImportResult,
	ResolvedCamera,
} from "@shared/camera.types";
import { parseXmAddress } from "@shared/xmeye";
import { go2rtcService } from "../bridge/go2rtcService";
import { applicationStore } from "../storage/applicationStore";
import { resolveCameraSources, type ResolvedSources } from "./cameraResolver";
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
		fitMode: camera.fitMode,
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
	base: { id: string; createdAt: string; enabled: boolean; fitMode: CameraFitMode },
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
		fitMode: base.fitMode,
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
				{ id: makeCameraId(camera.name), createdAt: timestamp, enabled: true, fitMode: "cover" },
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
		{ id: makeCameraId(input.name), createdAt: timestamp, enabled: input.enabled ?? true, fitMode: "cover" },
		input,
	);
	applicationStore.setCameras([...applicationStore.getCameras(), camera]);
	return camera;
}

/** Strips embedded userinfo (e.g. `rtsp://user:pass@host/...`) before a source URL is ever sent to the renderer. */
function withoutCredentials(source: string | null): string {
	if (!source) return "";
	try {
		const url = new URL(source);
		url.username = "";
		url.password = "";
		return url.toString();
	} catch {
		return source;
	}
}

export function getEditableFields(id: string): CameraEditableFields {
	const camera = applicationStore.getCameras().find((item) => item.id === id);
	if (!camera) {
		throw new Error(`Câmera "${id}" não encontrada.`);
	}
	// XMEye/DVR-IP sources are re-derived from `xaddrs` alone on every resolve
	// (see resolveXmCamera) — showing the generated dvrip:// URL here would
	// just confuse editing, since typing into it has no effect.
	const isXmEye = camera.sourceType === "dvrip";
	return {
		name: camera.name,
		xaddrs: camera.xaddrs,
		username: camera.username,
		lowQualityUrl: isXmEye ? "" : withoutCredentials(camera.lowQualitySource),
		highQualityUrl: isXmEye ? "" : withoutCredentials(camera.highQualitySource),
		enabled: camera.enabled,
	};
}

export async function updateCamera(id: string, input: CameraInput): Promise<Camera> {
	const cameras = applicationStore.getCameras();
	const index = cameras.findIndex((camera) => camera.id === id);
	if (index === -1) {
		throw new Error(`Câmera "${id}" não encontrada.`);
	}

	const current = cameras[index];
	// Empty password from the edit form means "keep the current one" — the
	// renderer never receives the stored password to prefill it with.
	const effectiveInput: CameraInput = input.password ? input : { ...input, password: current.password };
	const updated = await buildCamera(
		{
			id: current.id,
			createdAt: current.createdAt,
			enabled: input.enabled ?? current.enabled,
			fitMode: current.fitMode,
		},
		effectiveInput,
	);
	cameras[index] = updated;
	applicationStore.setCameras(cameras);
	return updated;
}

export function setCameraFitMode(id: string, fitMode: CameraFitMode): Camera {
	const cameras = applicationStore.getCameras();
	const index = cameras.findIndex((camera) => camera.id === id);
	if (index === -1) {
		throw new Error(`Câmera "${id}" não encontrada.`);
	}
	const updated = { ...cameras[index], fitMode, updatedAt: nowIso() };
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
		{
			id: current.id,
			createdAt: current.createdAt,
			enabled: current.enabled,
			fitMode: current.fitMode,
		},
		current,
	);
	cameras[index] = updated;
	applicationStore.setCameras(cameras);
	return updated;
}

/** Real dual-subtype probe for XMEye/DVR-IP — tries low (subtype=1) then high (subtype=0) separately via go2rtc's own API. */
async function testXmEyeConnection(
	xaddrs: string,
	resolved: ResolvedSources,
): Promise<{ ok: boolean; message: string }> {
	const address = parseXmAddress(xaddrs);
	const dvr = `${address.host}:${address.port}`;

	const low = await go2rtcService.probe(resolved.lowSource);
	const high = await go2rtcService.probe(resolved.highSource);

	if (low.ok && high.ok) {
		return {
			ok: true,
			message: [
				"Conexão realizada.",
				"",
				"Protocolo: XMEye / DVR-IP",
				`DVR: ${dvr}`,
				`Canal: ${address.channel}`,
				"Baixa qualidade: disponível",
				"Alta qualidade: disponível",
			].join("\n"),
		};
	}

	if (low.ok !== high.ok) {
		const failed = low.ok ? high : low;
		const lines = low.ok
			? ["Baixa qualidade: disponível", "Alta qualidade: indisponível"]
			: ["Baixa qualidade: indisponível", "Alta qualidade: disponível"];
		return {
			ok: true,
			message: [
				"Conexão parcial.",
				"",
				...lines,
				"",
				"A câmera continuará funcionando com a qualidade secundária.",
				failed.message,
			].join("\n"),
		};
	}

	return {
		ok: false,
		message: [
			`Não foi possível abrir o canal ${address.channel} do DVR.`,
			`DVR: ${dvr}`,
			"Confira o endereço, a porta, o usuário e a senha.",
			"",
			low.message,
		].join("\n"),
	};
}

export async function testCameraInput(
	input: CameraInput,
): Promise<{ ok: boolean; message: string }> {
	let resolved: ResolvedSources;
	try {
		resolved = await resolveCameraSources(toImportedShape(input));
	} catch (error) {
		return { ok: false, message: error instanceof Error ? error.message : String(error) };
	}

	if (resolved.sourceType === "dvrip") {
		try {
			return await testXmEyeConnection(input.xaddrs, resolved);
		} catch (error) {
			return { ok: false, message: error instanceof Error ? error.message : String(error) };
		}
	}

	// RTSP/ONVIF: unchanged from before — resolving without throwing already
	// proves the format/credentials are usable (ONVIF's resolver performs a
	// real device handshake; RTSP is a direct URL with no discovery step).
	return { ok: true, message: "Fonte resolvida com sucesso." };
}
