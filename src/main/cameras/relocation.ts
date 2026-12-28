import type { Camera } from "@shared/camera.types";
import type { Discovered } from "./discovery";

const HOST = /^[a-z]+:\/\/(?:[^/?#]*@)?([^/?#:@]+)/i;

export function hostOf(camera: Pick<Camera, "sourceType" | "xaddrs" | "lowQualitySource">): string | null {
	if (camera.sourceType === "usb") return null;
	const address =
		camera.sourceType === "rtsp" || camera.sourceType === "http" ? camera.lowQualitySource : camera.xaddrs;
	return HOST.exec(address?.trim() ?? "")?.[1].toLowerCase() ?? null;
}

/**
 * Whether the camera can be asked through ONVIF. With RTSP addresses typed by hand, the ONVIF one counts only on the same
 * host: the password was given for that device, and must not go to another.
 */
export function hasOnvif(camera: Pick<Camera, "sourceType" | "xaddrs" | "lowQualitySource">): boolean {
	if (camera.sourceType === "http" || camera.sourceType === "tapo" || camera.sourceType === "usb") return false;
	if (camera.sourceType !== "rtsp") return camera.sourceType === "onvif";
	const address = camera.xaddrs.trim();
	return /^https?:/i.test(address) && HOST.exec(address)?.[1].toLowerCase() === hostOf(camera);
}

/** XMEye is asked through the DVR itself, with the login already in use. */
export const hasPtz = (camera: Parameters<typeof hasOnvif>[0]) => camera.sourceType === "dvrip" || hasOnvif(camera);

/** Works on the text, so the password and the rest of the address stay exactly as they were. */
export function changeHost(address: string, from: string, to: string): string {
	const host = HOST.exec(address);
	if (host?.[1].toLowerCase() !== from) return address;
	const start = host[0].length - host[1].length;
	return address.slice(0, start) + to + address.slice(host[0].length);
}

export function moveCamera(camera: Camera, to: string): Camera {
	const from = hostOf(camera);
	if (!from) return camera;
	const change = (address: string | null) => address && changeHost(address, from, to);
	return {
		...camera,
		xaddrs: changeHost(camera.xaddrs, from, to),
		lowQualitySource: change(camera.lowQualitySource),
		highQualitySource: change(camera.highQualitySource),
		updatedAt: new Date().toISOString(),
	};
}

export type Location = { state: "moved"; from: string; to: string } | { state: "same" | "ambiguous" | "missing" };

/** Any device can copy the identifier of another, so the answer is only a suggestion. */
export function locate(camera: Camera, cameras: Camera[], found: Discovered[]): Location {
	const from = hostOf(camera);
	if (!from || !camera.deviceId) return { state: "missing" };
	const hosts = new Set(found.filter(({ deviceId }) => deviceId === camera.deviceId).map(({ host }) => host));
	if (hosts.has(from)) return { state: "same" };
	const taken = new Set(cameras.map(hostOf));
	const free = [...hosts].filter((host) => !taken.has(host));
	if (free.length > 1) return { state: "ambiguous" };
	return free.length ? { state: "moved", from, to: free[0] } : { state: "missing" };
}
