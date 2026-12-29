import { t } from "@shared/i18n";
import { Cam, type OnvifProfile } from "onvif";
import type { ImportedCamera } from "@shared/camera.types";
import { onvifChannelOf } from "@shared/dvr";
import { injectCredentials } from "./sourceUtils";
import { CameraError, parseRtsp } from "./destinations";
import type { ResolvedPair } from "./xmResolver";

function parseXaddrs(xaddrs: string): {
	hostname: string;
	port: number;
	path: string;
} {
	const url = new URL(xaddrs);
	return {
		hostname: url.hostname,
		port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
		path: url.pathname === "/" ? "/onvif/device_service" : url.pathname,
	};
}

/** What cheap cameras do with a command they do not know, instead of refusing it. */
export const hungUp = (error: Error) =>
	/ECONNRESET|socket hang up/i.test(`${(error as NodeJS.ErrnoException).code} ${error.message}`);

/**
 * Cheap cameras hang up when asked for the time, the first step of the library, or list only part of
 * their services. The older way of asking still works on them. Without their time, this computer's is used.
 */
async function askDirectly(cam: Cam): Promise<void> {
	cam.timeShift ??= Date.now() - process.uptime() * 1000;
	const step = (ask: (done: (error: Error | null) => void) => void) =>
		new Promise<void>((resolve, reject) => ask((error) => (error ? reject(error) : resolve())));
	await step((done) => cam.getCapabilities(done));
	await step((done) => cam.getProfiles(done));
}

export function connectCam(camera: Pick<ImportedCamera, "xaddrs" | "username" | "password">): Promise<Cam> {
	const { hostname, port, path } = parseXaddrs(camera.xaddrs);
	const url = new URL(camera.xaddrs);
	if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
		throw new CameraError(t("Endereço ONVIF inválido."));
	return new Promise((resolve, reject) => {
		new Cam(
			{
				hostname,
				preserveAddress: true,
				useSecure: url.protocol === "https:",
				port,
				path,
				username: camera.username,
				password: camera.password,
				timeout: 10000,
			},
			function connectCallback(this: Cam, err: Error | null) {
				if (!err && this.profiles?.length) return resolve(this);
				// Only for a camera that hangs up: a refused password or no answer would just repeat.
				if (err && !hungUp(err)) return reject(err);
				askDirectly(this).then(
					() => resolve(this),
					(failure) => (err ? reject(failure) : resolve(this)),
				);
			},
		);
	});
}

function getStreamUri(cam: Cam, profileToken: string, camera: ImportedCamera): Promise<string> {
	return new Promise((resolve, reject) => {
		cam.getStreamUri({ protocol: "RTSP", profileToken }, (err, stream) => {
			if (err || !stream) {
				reject(err ?? new Error(t("Resposta vazia do ONVIF GetStreamUri.")));
				return;
			}
			try {
				const target = parseRtsp(stream.uri);
				const host = target.hostname.toLowerCase();
				if (
					host !== new URL(camera.xaddrs).hostname.toLowerCase() &&
					host !== camera.authorizedRtspHost?.trim().toLowerCase()
				) {
					throw new CameraError(
						"O dispositivo indicou outro host RTSP. Confira e autorize explicitamente o host " + host + ".",
					);
				}
				target.username = "";
				target.password = "";
				resolve(injectCredentials(target.toString(), camera.username, camera.password));
			} catch (error) {
				reject(error);
			}
		});
	});
}

function profilePixelCount(profile: OnvifProfile): number {
	const resolution = profile.videoEncoderConfiguration?.resolution;
	return (resolution?.width ?? 0) * (resolution?.height ?? 0);
}

const sourceOf = (profile: OnvifProfile) => profile.videoSourceConfiguration?.sourceToken;
const sourcesOf = (profiles: OnvifProfile[]) => [
	...new Set(profiles.map(sourceOf).filter((source) => source !== undefined)),
];

/** A DVR lists the profiles of all its channels together. Keeps only the ones of one channel. */
export function channelProfiles(profiles: OnvifProfile[], channel: number): OnvifProfile[] {
	const sources = sourcesOf(profiles);
	if (channel > Math.max(sources.length, 1)) throw new CameraError(t("O aparelho não tem o canal {0}.", channel));
	if (sources.length < 2) return profiles;
	return profiles.filter((profile) => sourceOf(profile) === sources[channel - 1]);
}

/** With RTSP addresses typed by hand, nothing says which channel of a DVR they show. */
export const channelUnknown = (camera: Pick<ImportedCamera, "xaddrs">, profiles: OnvifProfile[]) =>
	sourcesOf(profiles).length > 1 && !/#channel=\d/i.test(camera.xaddrs);

export async function countOnvifChannels(
	device: Pick<ImportedCamera, "xaddrs" | "username" | "password">,
): Promise<number> {
	const { profiles } = await connectCam(device);
	return Math.max(sourcesOf(profiles ?? []).length, 1);
}

/** Applies plan §7 Regra 2: resolve RTSP URIs from ONVIF media profiles, lowest/highest resolution. */
export async function resolveOnvifCamera(camera: ImportedCamera): Promise<ResolvedPair> {
	const cam = await connectCam(camera);
	const profiles = channelProfiles(cam.profiles ?? [], onvifChannelOf(camera.xaddrs));

	if (profiles.length === 0) {
		throw new Error(t("Nenhum perfil ONVIF encontrado para a câmera \"{0}\".", camera.name));
	}

	const sorted = [...profiles].sort((a, b) => profilePixelCount(a) - profilePixelCount(b));
	const lowProfile = sorted[0];
	const highProfile = sorted[sorted.length - 1];

	const lowSource = await getStreamUri(cam, lowProfile.$.token, camera);
	const highSource = sorted.length > 1 ? await getStreamUri(cam, highProfile.$.token, camera) : lowSource;

	return { lowSource, highSource };
}
