import type { ImportedCamera } from "@shared/camera.types";

const XM_PATTERN = /^xm:\/\/([^:/]+):(\d+)\/:(\d+)$/i;

export interface ResolvedPair {
	lowSource: string;
	highSource: string;
}

export function resolveXmCamera(camera: ImportedCamera): ResolvedPair {
	const match = XM_PATTERN.exec(camera.xaddrs.trim());
	if (!match) {
		throw new Error(`xaddrs XMEye inválido para a câmera "${camera.name}": ${camera.xaddrs}`);
	}

	const [, host, port, channel] = match;
	const user = encodeURIComponent(camera.username);
	const pass = encodeURIComponent(camera.password);
	const base = `dvrip://${user}:${pass}@${host}:${port}?channel=${channel}`;

	return {
		lowSource: `${base}&subtype=1`,
		highSource: `${base}&subtype=0`,
	};
}
