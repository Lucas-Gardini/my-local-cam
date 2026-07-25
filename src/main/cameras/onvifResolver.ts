import { Cam, type OnvifProfile } from "onvif";
import type { ImportedCamera } from "@shared/camera.types";
import { injectCredentials } from "./sourceUtils";
import type { ResolvedPair } from "./xmResolver";

function parseXaddrs(xaddrs: string): { hostname: string; port: number; path: string } {
	const url = new URL(xaddrs);
	return {
		hostname: url.hostname,
		port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
		path: url.pathname || "/onvif/device_service",
	};
}

function connectCam(camera: ImportedCamera): Promise<Cam> {
	const { hostname, port, path } = parseXaddrs(camera.xaddrs);
	return new Promise((resolve, reject) => {
		new Cam(
			{
				hostname,
				port,
				path,
				username: camera.username,
				password: camera.password,
				timeout: 10000,
			},
			function connectCallback(this: Cam, err: Error | null) {
				if (err) reject(err);
				else resolve(this);
			},
		);
	});
}

function getStreamUri(cam: Cam, profileToken: string, camera: ImportedCamera): Promise<string> {
	return new Promise((resolve, reject) => {
		cam.getStreamUri({ protocol: "RTSP", profileToken }, (err, stream) => {
			if (err || !stream) {
				reject(err ?? new Error("Resposta vazia do ONVIF GetStreamUri."));
				return;
			}
			// Device-reported URIs rarely embed credentials even though the RTSP
			// server still requires them, so inject the same way as plan §7 Regra 1.
			resolve(injectCredentials(stream.uri, camera.username, camera.password));
		});
	});
}

function profilePixelCount(profile: OnvifProfile): number {
	const resolution = profile.videoEncoderConfiguration?.resolution;
	return (resolution?.width ?? 0) * (resolution?.height ?? 0);
}

/** Applies plan §7 Regra 2: resolve RTSP URIs from ONVIF media profiles, lowest/highest resolution. */
export async function resolveOnvifCamera(camera: ImportedCamera): Promise<ResolvedPair> {
	const cam = await connectCam(camera);
	const profiles = cam.profiles ?? [];

	if (profiles.length === 0) {
		throw new Error(`Nenhum perfil ONVIF encontrado para a câmera "${camera.name}".`);
	}

	const sorted = [...profiles].sort((a, b) => profilePixelCount(a) - profilePixelCount(b));
	const lowProfile = sorted[0];
	const highProfile = sorted[sorted.length - 1];

	const lowSource = await getStreamUri(cam, lowProfile.$.token, camera);
	const highSource =
		sorted.length > 1 ? await getStreamUri(cam, highProfile.$.token, camera) : lowSource;

	return { lowSource, highSource };
}
