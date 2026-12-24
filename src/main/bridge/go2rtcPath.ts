import { join } from "node:path";

export function go2rtcExecutablePath(
	resources: string,
	platform: string = process.platform,
	arch: string = process.arch,
): string {
	return platform === "win32"
		? join(resources, "go2rtc", "go2rtc.exe")
		: join(resources, "go2rtc", `${platform}-${arch}`, "go2rtc");
}
