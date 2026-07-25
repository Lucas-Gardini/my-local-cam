import type { ImportedCamera, CameraSourceType } from "@shared/camera.types";
import { resolveOnvifCamera } from "./onvifResolver";
import { resolveRtspCamera } from "./rtspResolver";
import { resolveXmCamera } from "./xmResolver";

export interface ResolvedSources {
	sourceType: CameraSourceType;
	lowSource: string;
	highSource: string;
}

/** Central dispatch — plan §7: XMEye first, then explicit RTSP, then ONVIF profile discovery. */
export async function resolveCameraSources(camera: ImportedCamera): Promise<ResolvedSources> {
	if (camera.xaddrs.trim().toLowerCase().startsWith("xm://")) {
		const { lowSource, highSource } = resolveXmCamera(camera);
		return { sourceType: "dvrip", lowSource, highSource };
	}

	const rtsp = resolveRtspCamera(camera);
	if (rtsp) {
		return { sourceType: "rtsp", lowSource: rtsp.lowSource, highSource: rtsp.highSource };
	}

	if (/^https?:\/\//i.test(camera.xaddrs.trim())) {
		const { lowSource, highSource } = await resolveOnvifCamera(camera);
		return { sourceType: "onvif", lowSource, highSource };
	}

	throw new Error(`Fonte não reconhecida para a câmera "${camera.name}".`);
}
