import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { canReadLinuxLock, createLinuxScreenLock } from "../src/main/linuxScreenLock";

const announce = (value: boolean) =>
	execFileSync("dbus-send", [
		"--session",
		"--type=signal",
		"/org/gnome/ScreenSaver",
		"org.gnome.ScreenSaver.ActiveChanged",
		`boolean:${value}`,
	]);

/** A private bus, so the computer running the tests is never touched. */
it.skipIf(process.platform !== "linux")("percebe o bloqueio pelo dbus-monitor de verdade", async () => {
	expect(canReadLinuxLock()).toBe(true);
	const bus = spawn("dbus-daemon", ["--session", "--nofork", "--print-address=1"], {
		stdio: ["ignore", "pipe", "ignore"],
	});
	const locked = vi.fn();
	const monitor = createLinuxScreenLock({ locked });
	try {
		const [address] = await once(bus.stdout, "data");
		vi.stubEnv("DBUS_SESSION_BUS_ADDRESS", String(address).trim());
		monitor.set(true);
		// The monitor takes a moment to connect, so the signal is repeated until it is heard.
		await vi.waitFor(
			() => {
				announce(true);
				expect(locked).toHaveBeenCalled();
			},
			{ timeout: 8_000, interval: 200 },
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		locked.mockClear();
		announce(false);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(locked).not.toHaveBeenCalled();
	} finally {
		monitor.set(false);
		bus.kill();
		vi.unstubAllEnvs();
	}
}, 15_000);
