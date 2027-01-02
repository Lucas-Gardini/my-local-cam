import { t } from "@shared/i18n";
import type { Cam } from "onvif";
import { onvifChannelOf } from "@shared/dvr";
import type { Camera, PtzCapabilities, PtzMove, PtzPositions } from "@shared/camera.types";
import { parseXmAddress } from "@shared/xmeye";
import { connectDvr, DvrError } from "../recordings/dvr";
import { cancelDiscovery } from "./discovery";
import { channelProfiles, channelUnknown, connectCam, hungUp } from "./onvifResolver";
import { createMotion, type Motion, MOVE_LIMIT } from "./ptzMotion";
import { hasPtz } from "./relocation";
import { createXmPtz } from "./xmPtz";

interface OnvifTarget {
	cam: Cam;
	profileToken: string;
	nodeToken?: string | number;
	/** As last read from the camera. */
	saved?: PtzPositions;
}
interface Controller {
	updatedAt: string;
	panTilt: boolean;
	zoom: boolean;
	motion: Motion;
	/** Absent in XMEye. */
	onvif?: OnvifTarget;
	close?(): Promise<void>;
}

const controllers = new Map<string, Controller>();
let generation = 0;
export function cameraGeneration() {
	return generation;
}

/** Cheap cameras have PTZ without describing any kind of movement. They turn, but have no zoom. */
const saysNothing = (configuration: object) => !Object.keys(configuration).some((key) => /^default.*Space$/.test(key));

function onvifMotion({ cam, profileToken }: OnvifTarget, caps: PtzCapabilities) {
	let axis: "turn" | "zoom" | null = null;
	async function stop() {
		axis = null;
		await new Promise<void>((resolve, reject) => {
			cam.stop({ profileToken, panTilt: caps.panTilt, zoom: caps.zoom }, (err) =>
				// A camera without this command ends the movement by its own time limit.
				err && !hungUp(err) ? reject(new Error(t("Falha ao parar PTZ."))) : resolve(),
			);
		});
	}
	return createMotion({
		stop,
		async move({ x, y, zoom }) {
			const next = zoom ? "zoom" : "turn";
			// Starting one does not end the other.
			if (axis && axis !== next) await stop();
			axis = next;
			await new Promise<void>((resolve, reject) => {
				cam.continuousMove(
					{ profileToken, x, y, zoom, onlySendPanTilt: !zoom, onlySendZoom: !!zoom, timeout: MOVE_LIMIT },
					(err) => (err ? reject(new Error(t("Falha no movimento PTZ."))) : resolve()),
				);
			});
		},
	});
}

/** Versions of the cameras whose DVR refused the password, and until when not to try it again. */
const refused = new Map<string, { updatedAt: string; until: number }>();
const REFUSED_WAIT = 30 * 60_000;

async function xmController(camera: Camera): Promise<Controller> {
	const { host, port, channel } = parseXmAddress(camera.xaddrs);
	const refusal = refused.get(camera.id);
	if (refusal?.updatedAt === camera.updatedAt && Date.now() < refusal.until) throw new DvrError("authentication");
	const device = createXmPtz(async () => {
		try {
			return await connectDvr({ host, port, username: camera.username, password: camera.password }, { timeout: 3000 });
		} catch (error) {
			if (error instanceof DvrError && error.reason === "authentication")
				refused.set(camera.id, { updatedAt: camera.updatedAt, until: Date.now() + REFUSED_WAIT });
			throw error;
		}
	}, channel);
	await device.check();
	return { updatedAt: camera.updatedAt, panTilt: true, zoom: true, motion: createMotion(device), close: device.close };
}

async function onvifController(camera: Camera): Promise<Controller | null> {
	const start = generation;
	const cam = await connectCam(camera);
	if (start !== generation) throw new Error(t("Operação cancelada."));
	// Moving the camera of another channel would be worse than not moving any.
	if (camera.sourceType === "rtsp" && channelUnknown(camera, cam.profiles ?? [])) return null;
	const profile = channelProfiles(cam.profiles ?? [], onvifChannelOf(camera.xaddrs)).find(
		(p) =>
			p.PTZConfiguration &&
			(p.PTZConfiguration.defaultContinuousPanTiltVelocitySpace ||
				p.PTZConfiguration.defaultContinuousZoomVelocitySpace ||
				saysNothing(p.PTZConfiguration)),
	);
	const configuration = profile?.PTZConfiguration;
	if (!profile || !configuration) return null;
	const caps = {
		panTilt: !!configuration.defaultContinuousPanTiltVelocitySpace || saysNothing(configuration),
		zoom: !!configuration.defaultContinuousZoomVelocitySpace,
	};
	const onvif = { cam, profileToken: profile.$.token, nodeToken: configuration.nodeToken };
	return { ...caps, updatedAt: camera.updatedAt, onvif, motion: onvifMotion(onvif, caps) };
}

/** XMEye does not say whether the camera turns. */
const describe = ({ panTilt, zoom, onvif }: Controller): PtzCapabilities => ({ panTilt, zoom, ...(!onvif && { unconfirmed: true }) });

export async function ptzCapabilities(camera: Camera): Promise<PtzCapabilities> {
	if (!hasPtz(camera) || !camera.enabled) throw new Error(t("PTZ indisponível."));
	const active = controllers.get(camera.id);
	// Somebody else is moving it now. Connecting again would be refused, and is not needed.
	if (active?.motion.moving() && active.updatedAt === camera.updatedAt) return describe(active);
	const start = generation;
	const xm = camera.sourceType === "dvrip";
	const controller = await (xm ? xmController(camera) : onvifController(camera));
	const previous = controllers.get(camera.id);
	if (start !== generation || previous?.motion.moving()) {
		void controller?.close?.();
		throw new Error(start !== generation ? t("Operação cancelada.") : t("PTZ ocupado."));
	}
	void previous?.close?.();
	if (!controller) {
		controllers.delete(camera.id);
		return { panTilt: false, zoom: false };
	}
	controllers.set(camera.id, controller);
	return describe(controller);
}

/** Null stops. The camera also stops by itself if the movement is not renewed. */
export async function ptz(camera: Camera, move: PtzMove | null) {
	const controller = controllers.get(camera.id);
	if (!move) return controller?.motion.stop();
	if (
		!controller ||
		camera.updatedAt !== controller.updatedAt ||
		!camera.enabled ||
		!(move.zoom ? controller.zoom : controller.panTilt)
	)
		throw new Error(t("Comando PTZ indisponível."));
	await controller.motion.move(move);
}

/** The library writes the text in the XML as it is. */
const xml = (text: string) =>
	text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Absent for XMEye, which does not list its positions. */
function readyTarget(camera: Camera): OnvifTarget | undefined {
	const controller = controllers.get(camera.id);
	if (!controller || camera.updatedAt !== controller.updatedAt || !camera.enabled)
		throw new Error(t("Comando PTZ indisponível."));
	if (controller.motion.moving()) throw new Error(t("PTZ ocupado."));
	return controller.onvif;
}
function targetWithPositions(camera: Camera): OnvifTarget {
	const target = readyTarget(camera);
	if (!target) throw new Error(t("Comando PTZ indisponível."));
	return target;
}

function request<T = void>(send: (done: (error?: Error | null, result?: T) => void) => void): Promise<T> {
	const start = generation;
	return new Promise((resolve, reject) =>
		send((error, result) => {
			if (error) reject(new Error(t("A câmera recusou o comando.")));
			else if (start !== generation) reject(new Error(t("Operação cancelada.")));
			else resolve(result as T);
		}),
	);
}

async function readPositions({ cam, profileToken }: OnvifTarget) {
	const byToken = await request<Record<string, { name?: unknown }>>((done) =>
		cam.getPresets({ profileToken }, (error, _byName, found) => done(error, found)),
	);
	return Object.entries(byToken).map(([token, { name }]) => ({
		token,
		name: (typeof name === "string" || typeof name === "number" ? String(name).trim() : "") || t("Posição {0}", token),
	}));
}

/** Null when the camera does not save positions. */
export async function ptzPositions(camera: Camera): Promise<PtzPositions | null> {
	const target = readyTarget(camera);
	if (!target) return null;
	const positions = await readPositions(target).catch(() => null);
	if (!positions) return null;
	const nodes = await request<Record<string, { homeSupported?: unknown }>>((done) =>
		target.cam.getNodes(done),
	).catch(() => ({}) as Record<string, { homeSupported?: unknown }>);
	target.saved = { positions, home: nodes?.[target.nodeToken ?? ""]?.homeSupported === true };
	return target.saved;
}

/** Only to places the camera itself listed. The camera stops there without another command. */
export async function ptzGoTo(camera: Camera, token: string | null): Promise<void> {
	const { cam, profileToken, saved } = targetWithPositions(camera);
	if (token === null ? !saved?.home : !saved?.positions.some((position) => position.token === token))
		throw new Error(t("Posição desconhecida."));
	await request((done) =>
		token === null
			? cam.gotoHomePosition({ profileToken }, done)
			: cam.gotoPreset({ profileToken, preset: xml(token) }, done),
	);
}

export async function ptzSavePosition(camera: Camera, name: string, replace: boolean) {
	const target = targetWithPositions(camera);
	const { cam, profileToken } = target;
	const home = target.saved?.home ?? false;
	// Someone else may have saved one in the meantime.
	const positions = await readPositions(target);
	target.saved = { positions, home };
	const key = name.toLocaleLowerCase();
	const same = positions.filter((position) => position.name.toLocaleLowerCase() === key);
	if (same.length > 1) throw new Error(t("Nome repetido na câmera."));
	if (same.length && !replace) return { state: "exists" as const, current: target.saved };
	const presetToken = same.length ? xml(same[0].token) : undefined;
	await request((done) => cam.setPreset({ profileToken, presetName: xml(name), presetToken }, done));
	target.saved = { positions: await readPositions(target).catch(() => positions), home };
	return { state: "saved" as const, current: target.saved };
}

async function release({ motion, close }: Controller) {
	// Device-side timeout remains active in ONVIF.
	await motion.stop().catch(() => {});
	await close?.();
}

export function invalidateController(id: string) {
	const controller = controllers.get(id);
	controllers.delete(id);
	if (controller) void release(controller);
}

export async function stopCameraOperations() {
	generation++;
	cancelDiscovery();
	const pending = Array.from(controllers.values(), release);
	controllers.clear();
	await Promise.allSettled(pending);
}
