import { expect, it, vi } from "vitest";
import { syncBridge, restartBridge } from "../src/main/ipc/bridgeHandlers";
const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: {} }));
vi.mock("../src/main/cameras/cameraRepository", () => ({ listResolvedCameras: read }));
vi.mock("../src/main/bridge/go2rtcService", () => ({
	go2rtcService: {
		sync: vi.fn(),
		start: vi.fn(),
		getStatus: () => ({ state: "stopped" }),
		restart: vi.fn(),
	},
}));
it("blocks delayed media updates and restarts after locking", async () => {
	await expect(syncBridge()).rejects.toThrow(/bloqueada/);
	await expect(restartBridge()).rejects.toThrow(/bloqueada/);
	expect(read).not.toHaveBeenCalled();
});

it("starts media after unlocking a stopped session", async () => {
	const { unlock } = await import("../src/main/ipc/guard");
	const { go2rtcService } = await import("../src/main/bridge/go2rtcService");
	unlock();
	read.mockReturnValue([]);
	await syncBridge();
	expect(go2rtcService.start).toHaveBeenCalledWith([]);
});
