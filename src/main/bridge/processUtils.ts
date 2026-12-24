import { spawn } from "node:child_process";

/** Windows fallback for processes that ignore a graceful kill signal. */
export function forceKillWindows(pid: number): void {
	spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on(
		"error",
		() => {},
	);
}
