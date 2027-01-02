import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addressOf } from "../src/server/control";
import { createUpgrades } from "../src/server/upgrade";

const MINUTE = 60_000;
let folder: string;
let now: number;
let listener: Server | null;
let heard: string[];
let changed: ReturnType<typeof vi.fn<() => void>>;
const socket = () => path.join(folder, "upgrade.sock");
const file = () => path.join(folder, "state.json");
const write = (state: object) => writeFileSync(file(), JSON.stringify({ at: now, ...state }));
const create = (version = "0.53.0") => createUpgrades({ socket: socket(), file: file(), version, changed, now: () => now });

/** As systemd does once the administrator turns it on. */
async function turnOn() {
	listener = createServer((client) => {
		let text = "";
		client.on("data", (part) => (text += part));
		client.on("end", () => heard.push(text));
		client.on("error", () => {});
	});
	listener.listen(addressOf(socket()));
	await once(listener, "listening");
}
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-pedido-"));
	now = 1_800_000_000_000;
	listener = null;
	heard = [];
	changed = vi.fn<() => void>();
});
afterEach(() => {
	listener?.close();
	rmSync(folder, { recursive: true });
});

it("is off until the administrator turns it on, and then asks nobody", () => {
	const upgrades = create();
	expect(upgrades.view()).toEqual({ enabled: false, progress: null });
	upgrades.request("0.54.0");
	expect(upgrades.view()).toEqual({ enabled: false, progress: null });
});
it("sends only the version, and only a newer one", async () => {
	await turnOn();
	const upgrades = create();
	expect(upgrades.view().enabled).toBe(true);
	for (const asked of ["0.53.0", "0.52.0", "0.54.0\nx", "reboot"]) upgrades.request(asked);
	expect(upgrades.view().progress).toBeNull();
	upgrades.request("0.54.0");
	upgrades.request("0.55.0");
	expect(upgrades.view().progress).toEqual({ state: "downloading", version: "0.54.0" });
	await vi.waitFor(() => expect(heard).toEqual(["0.54.0\n"]));
});
it("follows what the other program writes, and tells each change once", async () => {
	await turnOn();
	const upgrades = create();
	upgrades.request("0.54.0");
	changed.mockClear();
	upgrades.tick();
	expect(changed).not.toHaveBeenCalled();
	write({ state: "installing", version: "0.54.0" });
	upgrades.tick();
	upgrades.tick();
	expect(changed).toHaveBeenCalledOnce();
	expect(upgrades.view().progress).toEqual({ state: "installing", version: "0.54.0" });
});
it("does not take the result of another day as the answer", async () => {
	write({ state: "failed", version: "0.54.0", reason: "offline", at: now - 60 * MINUTE });
	await turnOn();
	const upgrades = create();
	upgrades.request("0.54.0");
	expect(upgrades.view().progress).toEqual({ state: "downloading", version: "0.54.0" });
	now += MINUTE;
	upgrades.tick();
	expect(upgrades.view().progress).toEqual({ state: "failed", version: "0.54.0", reason: "unanswered" });
	// And it can be tried again.
	upgrades.request("0.54.0");
	expect(upgrades.view().progress).toMatchObject({ state: "downloading" });
});
it("shows the result after the restart, while it is news", () => {
	write({ state: "done", version: "0.54.0" });
	const upgrades = create("0.54.0");
	expect(upgrades.view().progress).toEqual({ state: "done", version: "0.54.0" });
	now += 11 * MINUTE;
	expect(upgrades.view().progress).toBeNull();
	write({ state: "failed", version: "0.55.0", reason: "reverted" });
	expect(upgrades.view().progress).toEqual({ state: "failed", version: "0.55.0", reason: "reverted" });
	now += 25 * 60 * MINUTE;
	expect(upgrades.view().progress).toBeNull();
});
it("forgets a failure after the package was installed by hand, and a program that died", () => {
	write({ state: "failed", version: "0.54.0", reason: "offline" });
	expect(create("0.54.0").view().progress).toBeNull();
	write({ state: "installing", version: "0.55.0", at: now - 31 * MINUTE });
	expect(create("0.54.0").view().progress).toBeNull();
});
it("ignores a damaged file", () => {
	writeFileSync(file(), '{"state":"rm -rf"');
	expect(create().view().progress).toBeNull();
	write({ state: "done", version: "<b>" });
	expect(create().view().progress).toBeNull();
});
