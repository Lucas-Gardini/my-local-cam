import type { ImportedCamera } from "@shared/camera.types";
import { normalizeUsbAddress, parseUsbAddress } from "@shared/usb";
import type { ResolvedPair } from "./xmResolver";

/** Stores only normalized `usb://<index>`; runtime translation happens inside `go2rtcService`. */
export function resolveUsbCamera(camera: ImportedCamera): ResolvedPair {
	const { index } = parseUsbAddress(camera.xaddrs);
	const normalized = normalizeUsbAddress(index);
	return {
		lowSource: normalized,
		highSource: normalized,
	};
}
