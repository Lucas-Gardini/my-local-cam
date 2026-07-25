import type { ImportedCamera } from "@shared/camera.types";
import { buildDvripUrl, parseXmAddress } from "@shared/xmeye";

export interface ResolvedPair {
	lowSource: string;
	highSource: string;
}

/** Applies plan §7 Regra 3: xm:// addresses are XMEye/DVR-IP — low_quality_url/high_quality_url are ignored (they only ever carry DVR metadata, never a real URL). */
export function resolveXmCamera(camera: ImportedCamera): ResolvedPair {
	const address = parseXmAddress(camera.xaddrs);

	return {
		lowSource: buildDvripUrl({
			...address,
			username: camera.username,
			password: camera.password,
			subtype: 1,
		}),
		highSource: buildDvripUrl({
			...address,
			username: camera.username,
			password: camera.password,
			subtype: 0,
		}),
	};
}
