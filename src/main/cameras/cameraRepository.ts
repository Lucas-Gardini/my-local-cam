import { t } from "@shared/i18n";
import { randomBytes } from "node:crypto";
import type {
	Camera,
	CameraEditableFields,
	CameraFitMode,
	CameraInput,
	CameraSearch,
	CameraViewModel,
	CameraTestResult,
	DvrChannel,
	DvrInput,
	FoundDevice,
	ImportedCamera,
	ImportResult,
	ResolvedCamera,
} from "@shared/camera.types";
import { assertUnlocked } from "../ipc/lock";
import { onvifChannelOf, withOnvifChannel } from "@shared/dvr";
import { type Orientation, UPRIGHT } from "@shared/orientation";
import { isUsbAddress } from "@shared/usb";
import { isXmAddress, parseXmAddress } from "@shared/xmeye";
import { AUTHENTICATION_REFUSED, destination, prepareInput, CameraError, cameraErrorMessage, retainRtspCredentials } from "./destinations";
import { FFMPEG_INSTALL_HINT } from "./ffmpeg";
import { resolveTapoCamera } from "./tapoResolver";
import { go2rtcService } from "../bridge/go2rtcService";
import { applicationStore } from "../storage/applicationStore";
import { removals } from "../storage/removals";
import { resolveCameraSources, type ResolvedSources } from "./cameraResolver";
import { countOnvifChannels } from "./onvifResolver";
import { resolveXmCamera } from "./xmResolver";
import { injectCredentials, slugify } from "./sourceUtils";
import { type Discovered, identify, search } from "./discovery";
import { hasOnvif, hasPtz, hostOf, locate, moveCamera } from "./relocation";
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
	suggestion = null;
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
	const captureUnavailable =
		camera.sourceType === "usb" && go2rtcService.getCachedUsbMode() === "missing"
			? ("ffmpeg-missing" as const)
			: undefined;
	return {
		id: camera.id,
		name: camera.name,
		onvif: hasOnvif(camera),
		ptz: hasPtz(camera),
		enabled: camera.enabled,
		fitMode: camera.fitMode,
		orientation: camera.orientation ?? UPRIGHT,
		findable: !!camera.deviceId,
		recordings: camera.sourceType === "dvrip",
		...(captureUnavailable && { captureUnavailable }),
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
		orientation?: Orientation;
	},
	input: CameraInput,
	previous?: Camera,
): Promise<Camera> {
	const resolved = await resolveCameraSources(toImportedShape(prepareInput(input)));
	const camera: Camera = {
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
		...(base.orientation && { orientation: base.orientation }),
		createdAt: base.createdAt,
		updatedAt: nowIso(),
	};
	// Another address may be another device.
	if (previous?.deviceId && hostOf(previous) === hostOf(camera)) camera.deviceId = previous.deviceId;
	return camera;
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
		throw new Error(t("Câmera \"{0}\" não encontrada.", id));
	}
	// XMEye/DVR-IP, Tapo and USB sources are re-derived from `xaddrs` alone on every resolve.
	const generated = camera.sourceType !== "rtsp" && camera.sourceType !== "http";
	return {
		name: camera.name,
		xaddrs: /[@?]/.test(camera.xaddrs) ? withoutCredentials(camera.xaddrs) : camera.xaddrs,
		username: camera.username,
		lowQualityUrl: generated ? "" : withoutCredentials(camera.lowQualitySource),
		highQualityUrl: generated ? "" : withoutCredentials(camera.highQualitySource),
		enabled: camera.enabled,
	};
}

/** Where to ask for the recordings of an XMEye camera. Never leaves the main process. */
export function recordingSource(id: string) {
	const camera = findCamera(id);
	if (camera.sourceType !== "dvrip") throw new CameraError(t("Esta câmera não oferece gravações pelo app."));
	const { host, port, channel } = parseXmAddress(camera.xaddrs);
	return { channel, target: { host, port, username: camera.username, password: camera.password } };
}

function checkEpoch(start: number) {
	assertUnlocked();
	if (start !== cameraGeneration()) throw new CameraError(t("Operação cancelada. Atualize a lista."));
}

function findCamera(id: string) {
	const current = listCameras().find((camera) => camera.id === id);
	if (!current) throw new CameraError(t("Câmera não encontrada. Atualize a lista."));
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
				throw new CameraError(t("Câmera alterada durante a operação. Atualize a lista."));
			}
		},
	};
}

function editInput(input: CameraInput, current?: Camera) {
	const effective = prepareInput(input, current);
	if (
		!current ||
		(current.sourceType !== "rtsp" && current.sourceType !== "http") ||
		input.password ||
		current.username !== input.username
	)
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

/** Cameras with the same answer are channels of the same device. */
function deviceOf(camera: Camera): string | null {
	if (camera.sourceType === "usb") return null;
	try {
		return destination(
			(camera.sourceType === "rtsp" || camera.sourceType === "http" ? camera.lowQualitySource : camera.xaddrs) ?? "",
			camera.sourceType === "rtsp" || camera.sourceType === "http",
		);
	} catch {
		return null;
	}
}

type Credentials = Pick<Camera, "username" | "password">;
const sameCredentials = (a: Credentials, b: Credentials) => a.username === b.username && a.password === b.password;

function changeCredentials(camera: Camera, { username, password }: Credentials): Camera {
	if (camera.sourceType === "usb") return camera;
	const updated = { ...camera, username, password, updatedAt: nowIso() };
	if (camera.sourceType === "dvrip") {
		const { lowSource, highSource } = resolveXmCamera(toImportedShape({ ...updated, lowQualityUrl: "", highQualityUrl: "" }));
		return { ...updated, lowQualitySource: lowSource, highQualitySource: highSource };
	}
	if (camera.sourceType === "tapo") {
		const { lowSource, highSource } = resolveTapoCamera(toImportedShape({ ...updated, lowQualityUrl: "", highQualityUrl: "" }));
		return { ...updated, lowQualitySource: lowSource, highQualitySource: highSource };
	}
	const change = (source: string | null) => {
		if (!source) return source;
		const url = new URL(source);
		// A URL typed with another user inside keeps it.
		if (
			decodeURIComponent(url.username) !== camera.username ||
			decodeURIComponent(url.password) !== camera.password
		)
			return source;
		url.username = "";
		url.password = "";
		return injectCredentials(url.toString(), username, password);
	};
	return {
		...updated,
		lowQualitySource: change(camera.lowQualitySource),
		highQualitySource: change(camera.highQualitySource),
	};
}

/** A new password on one channel goes to the other channels of the same DVR that used the old one. */
export async function updateDevice(id: string, input: CameraInput): Promise<{ camera: Camera; alsoUpdated: number }> {
	const before = findCamera(id);
	const camera = await updateCamera(id, input);
	const device = deviceOf(before);
	if (sameCredentials(before, camera) || !device || device !== deviceOf(camera)) return { camera, alsoUpdated: 0 };
	const siblings = new Set(
		listCameras()
			.filter((other) => other.id !== id && sameCredentials(other, before) && deviceOf(other) === device)
			.map((other) => other.id),
	);
	if (siblings.size) {
		applicationStore.setCameras(
			listCameras().map((other) => (siblings.has(other.id) ? changeCredentials(other, camera) : other)),
		);
		for (const other of siblings) invalidateController(other);
	}
	return { camera, alsoUpdated: siblings.size };
}

const channelOf = (xaddrs: string) =>
	isXmAddress(xaddrs) ? parseXmAddress(xaddrs).channel + 1 : onvifChannelOf(xaddrs);

export async function listDvrChannels({ xaddrs, username, password, count }: DvrInput): Promise<DvrChannel[]> {
	const start = cameraGeneration();
	const device = destination(xaddrs);
	const xm = isXmAddress(xaddrs);
	const total = xm ? count : await countOnvifChannels({ xaddrs, username, password });
	checkEpoch(start);
	const taken = new Set(
		listCameras()
			.filter((camera) => (camera.sourceType === "dvrip" || camera.sourceType === "onvif") && deviceOf(camera) === device)
			.map((camera) => channelOf(camera.xaddrs)),
	);
	return Array.from({ length: total }, (_, index) => ({
		channel: index + 1,
		xaddrs: xm ? xaddrs.replace(/:\d+\/?$/, `:${index}`) : withOnvifChannel(xaddrs, index + 1),
		registered: taken.has(index + 1),
	}));
}

export async function updateCamera(id: string, input: CameraInput, reconnect = false): Promise<Camera> {
	const operation = snapshot(id);
	const current = operation.current;
	if (!current) throw new CameraError(t("Câmera não encontrada."));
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
		: await buildCamera(base, effective, current);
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

/** Only fills what is missing: another device may have taken the address meanwhile. */
function rememberDevices(ids: Map<string, string>): void {
	const learned = (camera: Camera) => (camera.deviceId ? undefined : ids.get(hostOf(camera) ?? ""));
	const cameras = listCameras();
	// Without `updatedAt`, since nothing the user sees has changed.
	if (cameras.some(learned))
		applicationStore.setCameras(cameras.map((camera) => ({ ...camera, ...(learned(camera) && { deviceId: learned(camera) }) })));
}
const idsOf = (found: Discovered[]) =>
	new Map(found.flatMap(({ host, deviceId }): [string, string][] => (deviceId ? [[host, deviceId]] : [])));

export async function searchDevices(): Promise<FoundDevice[]> {
	const start = cameraGeneration();
	const found = await search();
	checkEpoch(start);
	rememberDevices(idsOf(found));
	const cameras = listCameras();
	return found.map(({ deviceId: _, ...device }) => ({
		...device,
		registered: cameras.filter((camera) => hostOf(camera) === device.host).map((camera) => camera.name),
	}));
}

/** Learns who each camera is while its address still works, to find it again later. True if it learned any. */
export async function identifyCameras(): Promise<boolean> {
	const start = cameraGeneration();
	const unknown = listCameras().filter((camera) => camera.enabled && !camera.deviceId);
	const ids = await identify(unknown.flatMap((camera) => hostOf(camera) ?? []));
	if (!ids.size) return false;
	checkEpoch(start);
	rememberDevices(ids);
	return true;
}

let suggestion: { id: string; from: string; to: string } | null = null;
const sameDevice = (from: string) => listCameras().filter((camera) => hostOf(camera) === from);

/** Nothing is sent to the new address besides the search itself, which carries no password. */
export async function findAgain(id: string): Promise<CameraSearch> {
	const start = cameraGeneration();
	suggestion = null;
	const found = await search();
	checkEpoch(start);
	const location = locate(findCamera(id), listCameras(), found);
	if (location.state !== "moved") return location;
	suggestion = { id, from: location.from, to: location.to };
	const others = sameDevice(location.from).filter((camera) => camera.id !== id);
	return { ...location, others: others.map((camera) => camera.name) };
}

/** Only accepts the address the user was just shown. Returns how many other cameras moved along. */
export function confirmMove(id: string, to: string): number {
	const agreed = suggestion;
	if (!agreed || agreed.id !== id || agreed.to !== to || hostOf(findCamera(id)) !== agreed.from)
		throw new CameraError(t("A busca não vale mais. Procure de novo."));
	suggestion = null;
	const moving = new Set(sameDevice(agreed.from).map((camera) => camera.id));
	applicationStore.setCameras(listCameras().map((camera) => (moving.has(camera.id) ? moveCamera(camera, to) : camera)));
	for (const camera of moving) invalidateController(camera);
	return moving.size - 1;
}

export function setCameraOrientation(id: string, orientation: Orientation): Camera {
	const updated = { ...findCamera(id), orientation, updatedAt: nowIso() };
	applicationStore.setCameras(listCameras().map((camera) => (camera.id === id ? updated : camera)));
	return updated;
}

/** The order of the list is the channel number, and also the order of the floating camera and of the remote page. */
export function reorderCameras(ids: string[]): void {
	const cameras = new Map(listCameras().map((camera) => [camera.id, camera]));
	const ordered = [...new Set(ids)].flatMap((id) => cameras.get(id) ?? []);
	if (ids.length !== cameras.size || ordered.length !== cameras.size)
		throw new CameraError(t("A lista de câmeras mudou. Tente de novo."));
	applicationStore.setCameras(ordered);
}

/** Paused, a camera keeps its registration and its places, but nothing connects to it. */
export function setCameraEnabled(id: string, enabled: boolean): void {
	const camera = findCamera(id);
	if (camera.enabled === enabled) return;
	const updated = { ...camera, enabled, updatedAt: nowIso() };
	applicationStore.setCameras(listCameras().map((other) => (other.id === id ? updated : other)));
	invalidateController(id);
	expireStreams(id);
}

export function removeCamera(id: string) {
	findCamera(id);
	removals.removeCamera(id);
	invalidateController(id);
	expireStreams(id);
}

export function restoreCamera(id: string) {
	if (!removals.restoreCamera(id)) throw new CameraError(t("Não dá mais para desfazer."));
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

async function probe(source: string, withPicture = false) {
	try {
		const { ok, reason, picture } = await go2rtcService.probe(source, withPicture);
		return { state: ok ? "online" : (reason ?? "unknown"), picture } as const;
	} catch {
		return { state: "unavailable" } as const;
	}
}

/** Quick answer about a stored camera. SD is enough to know that the device responds. */
export async function checkCamera(id: string): Promise<{ ok: boolean; message: string; refused?: string[] }> {
	const camera = findCamera(id);
	const { lowQualitySource } = camera;
	if (lowQualitySource && isUsbAddress(lowQualitySource)) {
		const status = await go2rtcService.getUsbCaptureStatus();
		if (status.mode === "missing") return { ok: false, message: t(FFMPEG_INSTALL_HINT) };
	}
	const assertBridge = () => {
		if (go2rtcService.getStatus().state !== "ready") throw new Error(t("Serviço de vídeo indisponível."));
	};
	assertBridge();
	const result = lowQualitySource ? (await probe(lowQualitySource)).state : "unavailable";
	// The bridge may have stopped meanwhile, which says nothing about the camera.
	assertBridge();
	if (result === "online") return { ok: true, message: "conectada" };
	const answer = { ok: false, message: failureMessages[result] };
	if (result !== "authentication") return answer;
	const device = deviceOf(camera);
	const siblings = listCameras().filter((other) => device && sameCredentials(other, camera) && deviceOf(other) === device);
	return { ...answer, refused: [...new Set([id, ...siblings.map((other) => other.id)])] };
}

/** `quick` tests only SD, enough to know whether a DVR channel has a picture. */
export async function testCameraInput(input: CameraInput, id?: string, quick = false): Promise<CameraTestResult> {
	try {
		const operation = snapshot(id);
		const resolved: ResolvedSources = await resolveCameraSources(
			toImportedShape(editInput(input, operation.current)),
		);
		operation.check();
		if (isUsbAddress(resolved.lowSource)) {
			const status = await go2rtcService.getUsbCaptureStatus();
			if (status.mode === "missing") {
				return { ok: false, status: "invalid-source", message: t(FFMPEG_INSTALL_HINT) };
			}
		}
		const same = resolved.lowSource === resolved.highSource;
		const low = await probe(resolved.lowSource, !quick);
		operation.check();
		const high = quick || same ? low : await probe(resolved.highSource, true);
		operation.check();
		const ok = low.state === "online" && high.state === "online";
		const describe = ({ state }: Awaited<ReturnType<typeof probe>>) =>
			state === "online" ? "conectada" : failureMessages[state];
		return {
			ok,
			status: ok ? "online" : [low.state, high.state].includes("authentication") ? "authentication-error" : "offline",
			message: quick ? describe(low) : "SD — " + describe(low) + "\nHD — " + describe(high),
			...(!quick && { low: low.picture, high: high.picture, same }),
		};
	} catch (error) {
		const message = cameraErrorMessage(error);
		return { ok: false, status: message === t(AUTHENTICATION_REFUSED) ? "authentication-error" : "invalid-source", message };
	}
}
