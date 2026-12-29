import { t } from "@shared/i18n";
import type { CameraSourceType, ImportedCamera } from "@shared/camera.types";
import { isTapoAddress } from "@shared/tapo";
import { isUsbAddress } from "@shared/usb";
import { isXmAddress } from "@shared/xmeye";
import { CameraError } from "./destinations";
import { resolveHttpCamera } from "./httpResolver";
import { resolveOnvifCamera } from "./onvifResolver";
import { resolveRtspCamera } from "./rtspResolver";
import { resolveTapoCamera } from "./tapoResolver";
import { resolveUsbCamera } from "./usbResolver";
import { resolveXmCamera } from "./xmResolver";

export interface ResolvedSources {
	sourceType: CameraSourceType;
	lowSource: string;
	highSource: string;
}

/** Central dispatch: XMEye, Tapo, USB, explicit RTSP, explicit HTTP/MJPEG, then ONVIF discovery. */
export async function resolveCameraSources(camera: ImportedCamera): Promise<ResolvedSources> {
	if (isXmAddress(camera.xaddrs)) {
		const { lowSource, highSource } = resolveXmCamera(camera);
		return { sourceType: "dvrip", lowSource, highSource };
	}

	if (isTapoAddress(camera.xaddrs)) {
		const { lowSource, highSource } = resolveTapoCamera(camera);
		return { sourceType: "tapo", lowSource, highSource };
	}

	if (isUsbAddress(camera.xaddrs)) {
		const { lowSource, highSource } = resolveUsbCamera(camera);
		return { sourceType: "usb", lowSource, highSource };
	}

	const rtsp = resolveRtspCamera(camera);
	if (rtsp) {
		return { sourceType: "rtsp", lowSource: rtsp.lowSource, highSource: rtsp.highSource };
	}

	const http = resolveHttpCamera(camera);
	if (http) {
		return { sourceType: "http", lowSource: http.lowSource, highSource: http.highSource };
	}

	if (/^https?:\/\//i.test(camera.xaddrs.trim())) {
		const { lowSource, highSource } = await resolveOnvifCamera(camera);
		return { sourceType: "onvif", lowSource, highSource };
	}

	throw new CameraError(t("Fonte não reconhecida para a câmera \"{0}\".", camera.name));
}
