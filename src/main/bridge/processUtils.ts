import { spawn } from "node:child_process";

/** Last resort for processes that ignore a graceful kill signal. */
export function forceKill(pid: number, platform = process.platform): void {
	if (platform !== "win32") {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			/* It has already exited. */
		}
		return;
	}
	spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on(
		"error",
		() => {},
	);
}
