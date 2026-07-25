import type { ImportedCamera } from "@shared/camera.types";
import { injectCredentials, isMetadataOnly, isRtspUrl } from "./sourceUtils";
import type { ResolvedPair } from "./xmResolver";

/** Applies plan §7 Regra 1: explicit RTSP URLs, with credential injection and cross-fill. */
export function resolveRtspCamera(camera: ImportedCamera): ResolvedPair | null {
	const lowRaw = camera.low_quality_url;
	const highRaw = camera.high_quality_url;

	const lowIsRtsp = !isMetadataOnly(lowRaw) && isRtspUrl(lowRaw);
	const highIsRtsp = !isMetadataOnly(highRaw) && isRtspUrl(highRaw);

	if (!lowIsRtsp && !highIsRtsp) {
		return null;
	}

	const low = lowIsRtsp ? injectCredentials(lowRaw, camera.username, camera.password) : null;
	const high = highIsRtsp ? injectCredentials(highRaw, camera.username, camera.password) : null;

	return {
		lowSource: low ?? (high as string),
		highSource: high ?? (low as string),
	};
}
