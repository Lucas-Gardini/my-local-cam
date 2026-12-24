import { join } from "node:path";

/** Only the Windows binary is bundled so far. */
export function go2rtcExecutablePath(resources: string, platform = process.platform): string {
	return join(resources, "go2rtc", platform === "win32" ? "go2rtc.exe" : "go2rtc");
}
