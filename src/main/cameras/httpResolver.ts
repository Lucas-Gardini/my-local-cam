import type { ImportedCamera } from "@shared/camera.types";
import { injectCredentials, isHttpStreamUrl, isMetadataOnly } from "./sourceUtils";
import type { ResolvedPair } from "./xmResolver";

/** Explicit HTTP/HTTPS (e.g. MJPEG) stream URLs with credential injection and cross-fill. */
export function resolveHttpCamera(camera: ImportedCamera): ResolvedPair | null {
	const lowRaw = camera.low_quality_url;
	const highRaw = camera.high_quality_url;

	const lowIsHttp = !isMetadataOnly(lowRaw) && isHttpStreamUrl(lowRaw);
	const highIsHttp = !isMetadataOnly(highRaw) && isHttpStreamUrl(highRaw);

	if (!lowIsHttp && !highIsHttp) {
		return null;
	}

	const low = lowIsHttp ? injectCredentials(lowRaw, camera.username, camera.password) : null;
	const high = highIsHttp ? injectCredentials(highRaw, camera.username, camera.password) : null;

	return {
		lowSource: low ?? (high as string),
		highSource: high ?? (low as string),
	};
}
