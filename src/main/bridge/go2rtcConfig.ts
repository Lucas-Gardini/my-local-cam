import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import type { ResolvedCamera } from "@shared/camera.types";

export const GO2RTC_HOST = "127.0.0.1";
export const GO2RTC_PORT = 1984;

export function go2rtcConfigPath(): string {
	return join(tmpdir(), "mylocalcam-go2rtc.yaml");
}

export function buildGo2rtcConfig(cameras: ResolvedCamera[]): string {
	const streams: Record<string, string> = {};
	for (const camera of cameras) {
		streams[camera.lowStreamName] = camera.lowSource;
		streams[camera.highStreamName] = camera.highSource;
	}

	return stringify({
		api: {
			listen: `${GO2RTC_HOST}:${GO2RTC_PORT}`,
			// The renderer is a `file://` page, so Chromium always sends
			// `Origin: null` on the WebSocket handshake. go2rtc's default
			// CheckOrigin compares that against the request host and rejects
			// it, silently failing every stream connection. The API is only
			// ever reachable from this app on loopback (never the LAN), so
			// disabling the browser-CSRF-style origin check here is safe.
			origin: "*",
		},
		log: { level: "warn" },
		streams,
	});
}

export async function writeGo2rtcConfig(cameras: ResolvedCamera[]): Promise<string> {
	const path = go2rtcConfigPath();
	await writeFile(path, buildGo2rtcConfig(cameras), "utf-8");
	return path;
}

export async function deleteGo2rtcConfig(): Promise<void> {
	await unlink(go2rtcConfigPath()).catch(() => {});
}
