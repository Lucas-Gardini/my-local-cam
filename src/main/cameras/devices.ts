import { randomUUID } from "node:crypto";
import { createSocket } from "node:dgram";
import type { Cam } from "onvif";
import { onvifChannelOf } from "@shared/dvr";
import type { Camera, PtzAction } from "@shared/camera.types";
import { channelProfiles, connectCam } from "./onvifResolver";

let cancel: (() => void) | undefined;
export function cancelDiscovery() {
	cancel?.();
}

// The ONVIF library hides its UDP socket. Own the socket so cancellation closes it immediately.
export function discover(): Promise<string[]> {
	cancelDiscovery();
	const request =
		Buffer.from(`<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
 <s:Header><a:MessageID>urn:uuid:${randomUUID()}</a:MessageID><a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To><a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action></s:Header>
 <s:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></s:Body></s:Envelope>`);
	return new Promise((resolve, reject) => {
		const socket = createSocket("udp4");
		const addresses = new Map<string, string>();
		let done = false;
		const timer = setTimeout(() => finish([...addresses.values()]), 4000);
		function finish(values?: string[]) {
			if (done) return;
			done = true;
			cancel = undefined;
			clearTimeout(timer);
			socket.close();
			if (values) resolve(values);
			else reject(new Error("Falha na descoberta ONVIF."));
		}
		cancel = () => finish([]);
		socket.on("error", () => finish());
		socket.on("message", (packet, sender) => {
			if (done || addresses.size >= 256 || addresses.has(sender.address))
				return;
			const raw = /<(?:[\w.-]+:)?XAddrs\b[^>]*>([^<]+)</i.exec(
				packet.toString(),
			)?.[1];
			for (const candidate of raw?.trim().split(/\s+/) ?? []) {
				try {
					const url = new URL(candidate);
					if (
						["http:", "https:"].includes(url.protocol) &&
						url.hostname === sender.address &&
						!url.username &&
						!url.password
					) {
						addresses.set(sender.address, url.origin + url.pathname);
						break;
					}
				} catch {
					/* Ignore malformed advertisements. */
				}
			}
		});
		socket.bind(0, () => {
			if (done) return;
			try {
				socket.setMulticastTTL(1);
				socket.send(request, 3702, "239.255.255.250");
			} catch {
				finish();
			}
		});
	});
}

interface Controller {
	cam: Cam;
	updatedAt: string;
	profileToken: string;
	panTilt: boolean;
	zoom: boolean;
	moving: boolean;
}

const controllers = new Map<string, Controller>();
let generation = 0;
export function cameraGeneration() {
	return generation;
}

export async function ptzCapabilities(camera: Camera) {
	if (camera.sourceType !== "onvif" || !camera.enabled)
		throw new Error("PTZ indisponível.");
	const start = generation;
	const cam = await connectCam(camera);
	if (start !== generation) throw new Error("Operação cancelada.");
	const profile = channelProfiles(cam.profiles, onvifChannelOf(camera.xaddrs)).find(
		(p) =>
			p.PTZConfiguration &&
			(p.PTZConfiguration.defaultContinuousPanTiltVelocitySpace ||
				p.PTZConfiguration.defaultContinuousZoomVelocitySpace),
	);
	const caps = {
		panTilt: !!profile?.PTZConfiguration?.defaultContinuousPanTiltVelocitySpace,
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
			err ? reject(new Error("Falha ao parar PTZ.")) : resolve(),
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
