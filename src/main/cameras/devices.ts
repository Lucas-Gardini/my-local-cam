import type { Cam } from "onvif";
import { onvifChannelOf } from "@shared/dvr";
import type { Camera, PtzAction, PtzPositions } from "@shared/camera.types";
import { cancelDiscovery } from "./discovery";
import { channelProfiles, channelUnknown, connectCam, hungUp } from "./onvifResolver";
import { hasOnvif } from "./relocation";

interface Controller {
	cam: Cam;
	updatedAt: string;
	profileToken: string;
	panTilt: boolean;
	zoom: boolean;
	moving: boolean;
	nodeToken?: string | number;
	/** As last read from the camera. */
	saved?: PtzPositions;
}

const controllers = new Map<string, Controller>();
let generation = 0;
export function cameraGeneration() {
	return generation;
}

/** Cheap cameras have PTZ without describing any kind of movement. They turn, but have no zoom. */
const saysNothing = (configuration: object) => !Object.keys(configuration).some((key) => /^default.*Space$/.test(key));

export async function ptzCapabilities(camera: Camera) {
	if (!hasOnvif(camera) || !camera.enabled)
		throw new Error("PTZ indisponível.");
	const start = generation;
	const cam = await connectCam(camera);
	if (start !== generation) throw new Error("Operação cancelada.");
	// Moving the camera of another channel would be worse than not moving any.
	if (camera.sourceType === "rtsp" && channelUnknown(camera, cam.profiles ?? [])) return { panTilt: false, zoom: false };
	const profile = channelProfiles(cam.profiles ?? [], onvifChannelOf(camera.xaddrs)).find(
		(p) =>
			p.PTZConfiguration &&
			(p.PTZConfiguration.defaultContinuousPanTiltVelocitySpace ||
				p.PTZConfiguration.defaultContinuousZoomVelocitySpace ||
				saysNothing(p.PTZConfiguration)),
	);
	const caps = {
		panTilt:
			!!profile?.PTZConfiguration &&
			(!!profile.PTZConfiguration.defaultContinuousPanTiltVelocitySpace || saysNothing(profile.PTZConfiguration)),
		zoom: !!profile?.PTZConfiguration?.defaultContinuousZoomVelocitySpace,
	};
	const previous = controllers.get(camera.id);
	if (previous?.moving) throw new Error("PTZ ocupado.");
	if (profile)
		controllers.set(camera.id, {
			...caps,
			cam,
			updatedAt: camera.updatedAt,
			profileToken: profile.$.token,
			nodeToken: profile.PTZConfiguration?.nodeToken,
			moving: false,
		});
	else controllers.delete(camera.id);
	return caps;
}

async function stop(controller: Controller) {
	if (!controller.moving) return;
	controller.moving = false;
	const { profileToken, panTilt, zoom } = controller;
	await new Promise<void>((resolve, reject) => {
		controller.cam.stop({ profileToken, panTilt, zoom }, (err) =>
			// A camera without this command ends the movement by its own time limit.
			err && !hungUp(err) ? reject(new Error("Falha ao parar PTZ.")) : resolve(),
		);
	});
}

export async function ptz(camera: Camera, action: PtzAction) {
	const controller = controllers.get(camera.id);
	if (action === "stop") return controller && stop(controller);
	const zoom = action === "in" || action === "out";
	if (
		!controller ||
		camera.updatedAt !== controller.updatedAt ||
		!camera.enabled ||
		!(zoom ? controller.zoom : controller.panTilt)
	)
		throw new Error("Comando PTZ indisponível.");
	if (controller.moving) throw new Error("PTZ ocupado.");
	controller.moving = true;
	try {
		await new Promise<void>((resolve, reject) => {
			controller.cam.continuousMove(
				{
					profileToken: controller.profileToken,
					x: action === "left" ? -0.5 : action === "right" ? 0.5 : 0,
					y: action === "up" ? 0.5 : action === "down" ? -0.5 : 0,
					zoom: action === "in" ? 0.5 : action === "out" ? -0.5 : 0,
					onlySendPanTilt: !zoom,
					onlySendZoom: zoom,
					timeout: 1500,
				},
				(err) =>
					err ? reject(new Error("Falha no movimento PTZ.")) : resolve(),
			);
		});
		// Stop may have arrived before a delayed move was accepted by the device.
		if (!controller.moving) {
			controller.moving = true;
			await stop(controller);
		}
	} catch (error) {
		await stop(controller);
		throw error;
	}
}

/** The library writes the text in the XML as it is. */
const xml = (text: string) =>
	text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function readyController(camera: Camera): Controller {
	const controller = controllers.get(camera.id);
	if (!controller || camera.updatedAt !== controller.updatedAt || !camera.enabled)
		throw new Error("Comando PTZ indisponível.");
	if (controller.moving) throw new Error("PTZ ocupado.");
	return controller;
}

function request<T = void>(send: (done: (error?: Error | null, result?: T) => void) => void): Promise<T> {
	const start = generation;
	return new Promise((resolve, reject) =>
		send((error, result) => {
			if (error) reject(new Error("A câmera recusou o comando."));
			else if (start !== generation) reject(new Error("Operação cancelada."));
			else resolve(result as T);
		}),
	);
}

async function readPositions({ cam, profileToken }: Controller) {
	const byToken = await request<Record<string, { name?: unknown }>>((done) =>
		cam.getPresets({ profileToken }, (error, _byName, found) => done(error, found)),
	);
	return Object.entries(byToken).map(([token, { name }]) => ({
		token,
		name: (typeof name === "string" || typeof name === "number" ? String(name).trim() : "") || `Posição ${token}`,
	}));
}

/** Null when the camera does not save positions. */
export async function ptzPositions(camera: Camera): Promise<PtzPositions | null> {
	const controller = readyController(camera);
	const positions = await readPositions(controller).catch(() => null);
	if (!positions) return null;
	const nodes = await request<Record<string, { homeSupported?: unknown }>>((done) =>
		controller.cam.getNodes(done),
	).catch(() => ({}) as Record<string, { homeSupported?: unknown }>);
	controller.saved = { positions, home: nodes?.[controller.nodeToken ?? ""]?.homeSupported === true };
	return controller.saved;
}

/** Only to places the camera itself listed. The camera stops there without another command. */
export async function ptzGoTo(camera: Camera, token: string | null): Promise<void> {
	const { cam, profileToken, saved } = readyController(camera);
	if (token === null ? !saved?.home : !saved?.positions.some((position) => position.token === token))
		throw new Error("Posição desconhecida.");
	await request((done) =>
		token === null
			? cam.gotoHomePosition({ profileToken }, done)
			: cam.gotoPreset({ profileToken, preset: xml(token) }, done),
	);
}

export async function ptzSavePosition(camera: Camera, name: string, replace: boolean) {
	const controller = readyController(camera);
	const { cam, profileToken } = controller;
	const home = controller.saved?.home ?? false;
	// Someone else may have saved one in the meantime.
	const positions = await readPositions(controller);
	controller.saved = { positions, home };
	const key = name.toLocaleLowerCase();
	const same = positions.filter((position) => position.name.toLocaleLowerCase() === key);
	if (same.length > 1) throw new Error("Nome repetido na câmera.");
	if (same.length && !replace) return { state: "exists" as const, current: controller.saved };
	const presetToken = same.length ? xml(same[0].token) : undefined;
	await request((done) => cam.setPreset({ profileToken, presetName: xml(name), presetToken }, done));
	controller.saved = { positions: await readPositions(controller).catch(() => positions), home };
	return { state: "saved" as const, current: controller.saved };
}

export function invalidateController(id: string) {
	const controller = controllers.get(id);
	controllers.delete(id);
	if (controller)
		void stop(controller).catch(() => {
			/* Device-side timeout remains active. */
		});
}

export async function stopCameraOperations() {
	generation++;
	cancelDiscovery();
	const pending = Array.from(controllers.values(), stop);
	controllers.clear();
	await Promise.allSettled(pending);
}
