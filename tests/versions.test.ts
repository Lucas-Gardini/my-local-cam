import { expect, it } from "vitest";
import { bridgeCommand, serverCommand } from "@shared/versions";

it("offers the short command only where it exists", () => {
	expect(serverCommand("0.53.0", "0.54.0")).toBe("sudo mylocalcam-server upgrade");
	expect(bridgeCommand("0.53.0", "0.54.0")).toBe("sudo mylocalcam-bridge upgrade");
	for (const old of ["0.52.0", null]) {
		expect(serverCommand(old, "0.54.0")).toContain("/releases/download/v0.54.0/MyLocalCam-Server-0.54.0-amd64.deb");
		expect(serverCommand(old, "0.54.0")).toMatch(/&& sudo apt install \.\/MyLocalCam-Server-0\.54\.0-amd64\.deb$/);
		expect(bridgeCommand(old, "0.54.0")).toMatch(/&& sudo apt install \.\/MyLocalCam-Bridge-0\.54\.0-all\.deb$/);
	}
});
