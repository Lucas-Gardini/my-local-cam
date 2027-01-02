import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ResolvedCamera } from "@shared/camera.types";

export const GO2RTC_HOST = "127.0.0.1";
export const GO2RTC_PORT = 1984;
/** Media of WebRTC, by UDP and by TCP. */
export const WEBRTC_PORT = 8555;

/** Path used up to v0.5. It is never created again, only removed if found. */
export function legacyGo2rtcConfigPath(): string {
	return join(tmpdir(), "mylocalcam-go2rtc.yaml");
}

/**
 * go2rtc accepts an inline JSON object in `-c` (JSON is valid YAML). This
 * object is intentionally static and contains no streams or camera data.
 */
export function buildGo2rtcInlineConfig(): string {
	return JSON.stringify({
		api: {
			listen: `${GO2RTC_HOST}:${GO2RTC_PORT}`,
			// Electron supplies a same-origin header for trusted viewers.
		},
		rtsp: { listen: "" },
		webrtc: {
			listen: `${GO2RTC_HOST}:${WEBRTC_PORT}`,
			candidates: [`${GO2RTC_HOST}:${WEBRTC_PORT}`],
			// Left out otherwise: who calls by TCP without candidates of its own would never be answered.
			filters: { loopback: true },
		},
		log: { level: "warn" },
	});
}

export function buildGo2rtcLaunchArguments(): string[] {
	return ["-c", buildGo2rtcInlineConfig()];
}

export function buildStreamRegistrations(
	baseUrl: string,
	cameras: ResolvedCamera[],
): Array<{ name: string; source: string; url: string }> {
	return cameras.flatMap((camera) =>
		[
			[camera.lowStreamName, camera.lowSource],
			[camera.highStreamName, camera.highSource],
		].map(([name, source]) => ({
			name,
			source,
			url: `${baseUrl}/api/streams?name=${encodeURIComponent(name)}&src=${encodeURIComponent(source)}`,
		})),
	);
}

export async function deleteLegacyGo2rtcConfig(): Promise<void> {
	await unlink(legacyGo2rtcConfigPath()).catch(() => {});
}
