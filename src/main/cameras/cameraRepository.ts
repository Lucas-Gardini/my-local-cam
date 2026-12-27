import { randomBytes } from "node:crypto";
import type {
	Camera,
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraViewModel,
	CameraTestResult,
	ImportedCamera,
	ImportResult,
	ResolvedCamera,
} from "@shared/camera.types";
import { assertUnlocked } from "../ipc/guard";
import { prepareInput, CameraError, cameraErrorMessage, retainRtspCredentials } from "./destinations";
import { go2rtcService } from "../bridge/go2rtcService";
import { applicationStore } from "../storage/applicationStore";
import { removals } from "../storage/removals";
import { resolveCameraSources, type ResolvedSources } from "./cameraResolver";
import { slugify } from "./sourceUtils";
import { cameraGeneration, invalidateController, stopCameraOperations } from "./devices";

function makeCameraId(name: string): string {
	const suffix = randomBytes(8).toString("hex");
	const base = slugify(name) || "camera";
	return `${base}-${suffix}`;
}

function nowIso(): string {
	return new Date().toISOString();
}

function toImportedShape(input: CameraInput): ImportedCamera {
	return {
		authorizedRtspHost: input.authorizedRtspHost,
		name: input.name,
		xaddrs: input.xaddrs,
		username: input.username,
		password: input.password,
		low_quality_url: input.lowQualityUrl,
		high_quality_url: input.highQualityUrl,
	};
}

export function listCameras(): Camera[] {
	return applicationStore.getCameras();
}

const streams = new Map<string, { source: string | null; name: string }>();
export function invalidateCameraSources() {
	streams.clear();
	removals.clear();
	void stopCameraOperations();
}

function streamName(camera: Camera, quality: "low" | "high") {
	const key = "camera_" + camera.id + "_" + quality;
	const source = quality === "low" ? camera.lowQualitySource : camera.highQualitySource;
	const existing = streams.get(key);
	if (existing?.source === source) return existing.name;
	const name = key + "_" + randomBytes(10).toString("hex");
	streams.set(key, { source, name });
	return name;
}

function expireStreams(id: string) {
	streams.delete("camera_" + id + "_low");
	streams.delete("camera_" + id + "_high");
}

export function toResolvedCamera(camera: Camera): ResolvedCamera | null {
	if (!camera.lowQualitySource || !camera.highQualitySource) return null;
	return {
		id: camera.id,
		name: camera.name,
		lowStreamName: streamName(camera, "low"),
		highStreamName: streamName(camera, "high"),
		lowSource: camera.lowQualitySource,
		highSource: camera.highQualitySource,
	};
}

export function toViewModel(camera: Camera): CameraViewModel {
	return {
		id: camera.id,
		name: camera.name,
		onvif: camera.sourceType === "onvif",
		enabled: camera.enabled,
		fitMode: camera.fitMode,
		lowStreamName: streamName(camera, "low"),
		highStreamName: streamName(camera, "high"),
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
	base: {
		id: string;
		createdAt: string;
		enabled: boolean;
		fitMode: CameraFitMode;
	},
	input: CameraInput,
): Promise<Camera> {
	const resolved = await resolveCameraSources(toImportedShape(prepareInput(input)));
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
	const start = cameraGeneration();
	const result: ImportResult = { imported: 0, ids: [], skipped: 0, errors: [] };
	const added: Camera[] = [];

	for (const [index, camera] of imported.entries()) {
		checkEpoch(start);
		try {
			const timestamp = nowIso();
			const resolved = await buildCamera(
				{
					id: makeCameraId(camera.name),
					createdAt: timestamp,
					enabled: true,
					fitMode: "cover",
				},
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
			result.ids.push(resolved.id);
			result.imported += 1;
		} catch (error) {
			result.skipped += 1;
			result.errors.push({
				index,
				name: camera.name,
				message: cameraErrorMessage(error),
			});
		}
	}

	checkEpoch(start);
	if (added.length) applicationStore.setCameras([...listCameras(), ...added]);
	return result;
}

export async function createCamera(input: CameraInput): Promise<Camera> {
	const start = cameraGeneration();
	const timestamp = nowIso();
	const camera = await buildCamera(
		{
			id: makeCameraId(input.name),
			createdAt: timestamp,
			enabled: input.enabled ?? true,
			fitMode: "cover",
		},
		input,
	);
	checkEpoch(start);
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
		for (const key of [...url.searchParams.keys()]) {
			if (/pass(word|wd)?|pwd|token|secret|auth|api[_-]?key/i.test(key)) url.searchParams.delete(key);
		}
		return url.toString();
	} catch {
		return "";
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
	const generated = camera.sourceType !== "rtsp";
	return {
		name: camera.name,
		xaddrs: /[@?]/.test(camera.xaddrs) ? withoutCredentials(camera.xaddrs) : camera.xaddrs,
		username: camera.username,
		lowQualityUrl: generated ? "" : withoutCredentials(camera.lowQualitySource),
		highQualityUrl: generated ? "" : withoutCredentials(camera.highQualitySource),
		enabled: camera.enabled,
	};
}

function checkEpoch(start: number) {
	assertUnlocked();
	if (start !== cameraGeneration()) throw new CameraError("Operação cancelada. Atualize a lista.");
}

function findCamera(id: string) {
	const current = listCameras().find((camera) => camera.id === id);
	if (!current) throw new CameraError("Câmera não encontrada. Atualize a lista.");
	return current;
}

function snapshot(id?: string) {
	const start = cameraGeneration();
	const revision = applicationStore.getCameraRevision();
	const current = id ? findCamera(id) : undefined;
	return {
		current,
		check() {
			checkEpoch(start);
			if (
				current &&
				revision !== applicationStore.getCameraRevision() &&
				JSON.stringify(current) !== JSON.stringify(findCamera(current.id))
			) {
				throw new CameraError("Câmera alterada durante a operação. Atualize a lista.");
			}
		},
	};
}

function editInput(input: CameraInput, current?: Camera) {
	const effective = prepareInput(input, current);
	if (!current || current.sourceType !== "rtsp" || input.password || current.username !== input.username)
		return effective;
	// Preserve hidden query fields only on the exact URL. A path change must
	// still pass the same user, protocol, host and port checks for userinfo.
	const restore = (value: string, source: string | null) => {
		if (!value || !source) return value;
		if (value === withoutCredentials(source)) return source;
		return retainRtspCredentials(value, source);
	};
	return {
		...effective,
		lowQualityUrl: restore(input.lowQualityUrl, current.lowQualitySource),
		highQualityUrl: restore(input.highQualityUrl, current.highQualitySource),
	};
}

export async function updateCamera(id: string, input: CameraInput, reconnect = false): Promise<Camera> {
	const operation = snapshot(id);
	const current = operation.current;
	if (!current) throw new CameraError("Câmera não encontrada.");
	const effective = editInput(input, current);
	const fields = getEditableFields(id);
	const unchanged =
		!reconnect &&
		current.lowQualitySource &&
		current.highQualitySource &&
		fields.xaddrs === input.xaddrs &&
		fields.username === input.username &&
		!input.password &&
		fields.lowQualityUrl === input.lowQualityUrl &&
		fields.highQualityUrl === input.highQualityUrl;
	const base = { ...current, enabled: input.enabled ?? current.enabled };
	const updated = unchanged
		? { ...base, name: input.name, updatedAt: nowIso() }
		: await buildCamera(base, effective);
	operation.check();
	applicationStore.setCameras(listCameras().map((camera) => (camera.id === id ? updated : camera)));
	invalidateController(id);
	if (reconnect || updated.enabled !== current.enabled) expireStreams(id);
	return updated;
}

export function setCameraFitMode(id: string, fitMode: CameraFitMode): Camera {
	const updated = { ...findCamera(id), fitMode, updatedAt: nowIso() };
	applicationStore.setCameras(listCameras().map((camera) => (camera.id === id ? updated : camera)));
	return updated;
}

export function removeCamera(id: string) {
	findCamera(id);
	removals.removeCamera(id);
	invalidateController(id);
	expireStreams(id);
}

export function restoreCamera(id: string) {
	if (!removals.restoreCamera(id)) throw new CameraError("Não dá mais para desfazer.");
}

export function reconnectCamera(id: string) {
	return updateCamera(id, { ...getEditableFields(id), password: "" }, true);
}

const failureMessages = {
	authentication: "autenticação recusada",
	timeout: "tempo de conexão esgotado",
	unavailable: "indisponível",
	"unsupported-codec": "formato não aceito",
	unknown: "falha desconhecida",
};

async function probe(source: string) {
	try {
		const result = await go2rtcService.probe(source);
		return result.ok ? "online" : (result.reason ?? "unknown");
	} catch {
		return "unavailable";
	}
}

/** Quick answer about a stored camera. SD is enough to know that the device responds. */
export async function checkCamera(id: string): Promise<{ ok: boolean; message: string }> {
	const { lowQualitySource } = findCamera(id);
	const assertBridge = () => {
		if (go2rtcService.getStatus().state !== "ready") throw new Error("Serviço de vídeo indisponível.");
	};
	assertBridge();
	const result = lowQualitySource ? await probe(lowQualitySource) : "unavailable";
	// The bridge may have stopped meanwhile, which says nothing about the camera.
	assertBridge();
	return result === "online" ? { ok: true, message: "conectada" } : { ok: false, message: failureMessages[result] };
}

export async function testCameraInput(input: CameraInput, id?: string): Promise<CameraTestResult> {
	try {
		const operation = snapshot(id);
		const resolved: ResolvedSources = await resolveCameraSources(
			toImportedShape(editInput(input, operation.current)),
		);
		operation.check();
		const low = await probe(resolved.lowSource);
		operation.check();
		const high = resolved.lowSource === resolved.highSource ? low : await probe(resolved.highSource);
		operation.check();
		const ok = low === "online" && high === "online";
		const describe = (value: Awaited<ReturnType<typeof probe>>) =>
			value === "online" ? "conectada" : failureMessages[value];
		return {
			ok,
			status: ok ? "online" : [low, high].includes("authentication") ? "authentication-error" : "offline",
			message: "SD — " + describe(low) + "\nHD — " + describe(high),
		};
	} catch (error) {
		return {
			ok: false,
			status: "invalid-source",
			message: cameraErrorMessage(error),
		};
	}
}
