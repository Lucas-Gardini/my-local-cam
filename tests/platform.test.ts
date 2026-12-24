import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { go2rtcExecutablePath } from "../src/main/bridge/go2rtcPath";
import { forceKill } from "../src/main/bridge/processUtils";

it("mantém o caminho do executável no Windows", () => {
	expect(existsSync(go2rtcExecutablePath("resources", "win32"))).toBe(true);
	expect(go2rtcExecutablePath("resources", "win32")).toMatch(/go2rtc[\\/]go2rtc\.exe$/);
});

it.each(["x64", "arm64"])("inclui o executável para Linux %s", (arch) => {
	expect(existsSync(go2rtcExecutablePath("resources", "linux", arch))).toBe(true);
});

const sleeper = async () => {
	const child = spawn(process.execPath, ["-e", "console.log(1);setInterval(()=>{},1000)"]);
	await once(child.stdout, "data");
	return child;
};
it.each(process.platform === "win32" ? (["win32", "linux"] as const) : (["linux"] as const))(
	"encerra à força um processo de verdade pelo caminho de %s",
	async (platform) => {
		const child = await sleeper();
		const exited = once(child, "exit");
		forceKill(child.pid as number, platform);
		await exited;
		expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
	},
);

it("ignora um processo que já terminou", () => {
	const kill = vi.spyOn(process, "kill").mockImplementation(() => {
		throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
	});
	expect(() => forceKill(12345, "linux")).not.toThrow();
	expect(kill).toHaveBeenCalledWith(12345, "SIGKILL");
	kill.mockRestore();
});
