import { it, expect, vi } from "vitest";
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));
import { guarded, trust, lock, unlock } from "../src/main/ipc/guard";
import { ipcMain } from "electron";
it("blocks secondary windows and rejects subframes", () => {
	const sender = { mainFrame: {} };
	trust(sender as never);
	guarded.handle("cameras:list", () => 42);
	const handler = vi.mocked(ipcMain.handle).mock.calls[0][1];
	const event = { sender, senderFrame: sender.mainFrame } as never;
	lock();
	expect(() => handler(event)).toThrow();
	unlock();
	expect(handler(event)).toBe(42);
	expect(() => handler({ sender, senderFrame: {} } as never)).toThrow();
});
