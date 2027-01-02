import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as controlApi from "../src/server/control";
import { ask, openControl } from "../src/server/control";
import { formatOutside, formatState, parseArguments, runCommand } from "../src/server/cli";
import { setLanguage } from "../src/shared/i18n";
import type { ServiceState } from "../src/server/service";

let folder: string;
beforeEach(() => {
	setLanguage("en");
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-controle-"));
});
afterEach(() => {
	setLanguage("pt");
	rmSync(folder, { recursive: true });
});

it("answers the commands of who runs the server", async () => {
	const file = path.join(folder, "controle.sock");
	const control = await openControl(file, {
		soma: async ([a, b]) => Number(a) + Number(b),
		erro: async () => {
			throw new Error("Não deu certo.");
		},
	});
	expect(await ask(file, "soma", [2, 3])).toBe(5);
	await expect(ask(file, "erro", [])).rejects.toThrow("Não deu certo.");
	await expect(ask(file, "constructor", [])).rejects.toThrow(/Unknown command/);
	// A power failure leaves the old socket behind.
	await control.close();
	const again = await openControl(file, { soma: async () => 1 });
	expect(await ask(file, "soma", [])).toBe(1);
	await again.close();
	await expect(ask(file, "soma", [])).rejects.toThrow(/service/);
});

it("reads what was typed", () => {
	expect(parseArguments(["disk", "add", "/srv/mylocalcam/hd", "--limit", "40GB"])).toEqual({ words: ["disk", "add", "/srv/mylocalcam/hd"], options: { limit: "40GB" } });
	expect(parseArguments(["import", "a.json", "--yes"])).toEqual({ words: ["import", "a.json"], options: { yes: true } });
	expect(() => parseArguments(["camera", "x", "--disk"])).toThrow(/--disk/);
	expect(() => parseArguments(["camera", "x", "--invalid", "1"])).toThrow(/--invalid/);
	expect(() => parseArguments(["camera", "x", "--disk", "--audio", "off"])).toThrow(/--disk/);
});

it("shows the state for a person to read", () => {
	const now = new Date(2026, 11, 31, 12).getTime();
	const state: ServiceState = {
		version: "1.2.3",
		bridge: "ready",
		outside: { link: null, enabled: false, status: "off", failure: null, devices: [], pairing: null },
		warnings: [{ kind: "camera", name: "Garagem", reason: "unavailable" }],
		disks: [
			{ id: "1", name: "hd", folder: "/srv/mylocalcam/hd", limit: null, reserve: false, capacity: 500 * 1024 ** 3, problem: null, since: now, space: { free: 100 * 1024 ** 3, total: 500 * 1024 ** 3 }, stuck: false, full: false, used: 380 * 1024 ** 3 },
			{ id: "2", name: "velho", folder: "/srv/mylocalcam/velho", limit: null, reserve: true, capacity: 1, problem: "The disk is not mounted.", since: now, space: null, stuck: false, full: false, used: 0 },
		],
		cameras: [
			{ id: "p", name: "Portão", status: "recording", since: now, reason: null, until: null, disk: "hd", video: "avc1", audio: "fLaC", lastFailure: { at: now - 3_600_000, reason: "timeout" }, oldest: now - 4.6 * 86_400_000, chosenDisk: null, sound: true },
			{ id: "g", name: "Garagem", status: "refused", since: now, reason: "authentication", until: now + 60_000, disk: null, video: null, audio: null, lastFailure: null, oldest: null, chosenDisk: "hd", sound: false },
		],
	};
	const text = formatState(state, now);
	expect(text).toMatch(/Portão.*recording on hd.*with audio.*4 days/);
	expect(text).toMatch(/Portão[^]*last failure: 31\/12 11:00, the camera stopped responding/);
	expect(text).toMatch(/Garagem.*password rejected.*12:01/);
	expect(text).toMatch(/hd.*380 GB.*100 GB free/);
	expect(text).toMatch(/velho.*reserve.*not mounted/);
	expect(text).toMatch(/Warnings[^]*Garagem is not recording/);
});


it("says how the access from the internet is", () => {
	expect(formatOutside({ link: null, enabled: false, status: "off", failure: null, devices: [], pairing: null })).toMatch(/outside link/);
	expect(formatOutside({ link: { name: "cameras.exemplo.com" }, enabled: true, status: "connected", failure: null, devices: [], pairing: null })).toBe("https://cameras.exemplo.com: connected");
	expect(formatOutside({ link: { name: "a.b" }, enabled: true, status: "connected", failure: null, version: "0.53.0", devices: [], pairing: null })).toMatch(/VPS package: 0\.53\.0$/);
	expect(formatOutside({ link: { name: "a.b" }, enabled: true, status: "connected", failure: null, version: null, devices: [], pairing: null })).toMatch(/older than 0\.53/);
	expect(formatOutside({ link: { name: "cameras.exemplo.com" }, enabled: true, status: "connecting", failure: "refused", devices: [], pairing: null })).toMatch(/connecting \(.*mylocalcam-bridge link\)/);
});

it("routes the commands of the access from the internet", async () => {
	const places = { data: folder, resources: folder, port: 0, control: path.join(folder, "control.sock") };
	const outside = { link: { name: "a.b" }, enabled: true, status: "connected", failure: null, devices: [], pairing: null };
	const calls: unknown[] = [];
	const send = vi.spyOn(controlApi, "ask").mockImplementation(async <T>(_file: string, name: string, args: unknown[]) => {
		calls.push([name, ...args]);
		return (name === "status" ? { outside } : outside) as T;
	});
	try {
		for (const typed of [[], ["link", "mlcb1:a", "b"], ["on"], ["off"], ["forget"]]) expect(await runCommand(["outside", ...typed], places)).toBe("https://a.b: connected");
		expect(calls).toEqual([["status"], ["outside link", "mlcb1:ab"], ["outside enable", true], ["outside enable", false], ["outside forget"]]);
		await expect(runCommand(["outside", "x"], places)).rejects.toThrow(/Unknown outside/);
		calls.length = 0;
		Object.assign(outside, {
			pairing: { code: "ABCDEFGH", expiresAt: 0 },
			devices: [{ id: "1", name: "iPhone", cameraIds: ["a", "b"], lastSeen: new Date(2027, 0, 1, 14, 2).getTime(), lastAddress: "203.0.113.1", watching: true }],
		});
		const paired = await runCommand(["outside", "pair", "Front gate", "Garage"], places);
		expect(paired).toMatch(/https:\/\/a\.b[^]*ABCD-EFGH[^]*10 minutes/);
		expect(await runCommand(["outside", "devices"], places)).toBe("  iPhone: 2 cameras, watching now, 203.0.113.1");
		expect(await runCommand(["outside", "revoke", "My", "phone"], places)).toMatch(/My phone removed/);
		expect(calls).toEqual([["outside pair", ["Front gate", "Garage"], { recordings: false, control: false }], ["status"], ["outside revoke", "My phone"]]);
		Object.assign(outside.devices[0], { recordings: true });
		expect(await runCommand(["outside", "devices"], places)).toBe("  iPhone: 2 cameras, with recordings, watching now, 203.0.113.1");
		await runCommand(["outside", "pair", "Garage", "--recordings"], places);
		expect(calls.at(-1)).toEqual(["outside pair", ["Garage"], { recordings: true, control: false }]);
		await runCommand(["outside", "pair", "Garage", "--control"], places);
		expect(calls.at(-1)).toEqual(["outside pair", ["Garage"], { recordings: false, control: true }]);
		Object.assign(outside.devices[0], { recordings: false, control: true });
		expect(await runCommand(["outside", "devices"], places)).toBe("  iPhone: 2 cameras, moves and speaks, watching now, 203.0.113.1");
		await expect(runCommand(["outside", "pair"], places)).rejects.toThrow(/camera/);
		await expect(runCommand(["outside", "revoke"], places)).rejects.toThrow(/device/);
	} finally {
		send.mockRestore();
	}
});

it("routes every English CLI command to the local service with the same arguments", async () => {
	const places = { data: folder, resources: folder, port: 0, control: path.join(folder, "control.sock") };
	const calls: [string, unknown[]][] = [];
	const state = { version: "1.2.3", bridge: "ready", warnings: [], disks: [], cameras: [{ name: "Gate" }], computers: [{ name: "My PC", connected: true }] };
	const results: Record<string, unknown> = { status: state, pair: "PAIR-CODE", import: 1, "disk add": "drive", camera: "Gate" };
	const send = vi.spyOn(controlApi, "ask").mockImplementation(async <T>(_file: string, name: string, args: unknown[]) => {
		calls.push([name, args]);
		return results[name] as T;
	});
	try {
		const run = (...args: string[]) => runCommand(args, places);
		expect(await run("--help")).toContain("Usage: mylocalcam-server");
		expect(calls).toHaveLength(0);
		expect(await run("pair")).toMatch(/^PAIR-CODE/);
		expect(await run("computer", "list")).toContain("My PC: connected");
		expect(await run("computer", "remove", "My", "PC")).toContain("My PC removed");
		const backup = path.join(folder, "backup.json");
		writeFileSync(backup, "{}");
		expect(await run("import", backup, "--yes")).toContain("1 camera imported");
		expect(await run("disk", "list")).toBe("No disks.");
		expect(await run("disk", "add", folder, "--limit", "40GB")).toContain("drive in use");
		await run("disk", "reserve", "drive");
		await run("disk", "reserve", "drive", "--undo");
		await run("camera", "Gate", "--disk", "drive", "--audio", "on");
		await run("camera", "Gate", "--disk", "auto", "--audio", "off");
		await run("camera", "Gate", "--audio", "off");
		await run("camera", "Gate", "--disk", "drive");
		await run("disk", "reserve", "HD", "Backup");
		await run("disk", "remove", "HD", "Backup");
		await expect(run("disk", "add", folder, "Backup")).rejects.toThrow(/Quote/);
		expect(calls).toEqual([
			["pair", []], ["status", []], ["computer remove", ["My PC"]], ["status", []],
			["import", ["{}", ""]], ["status", []],
			["disk check", [folder, 40 * 1024 ** 3]], ["disk add", [folder, 40 * 1024 ** 3]],
			["disk reserve", ["drive", true]], ["disk reserve", ["drive", false]],
			["camera", ["Gate", "drive", true]], ["camera", ["Gate", null, false]],
			["camera", ["Gate", false, false]], ["camera", ["Gate", "drive", null]],
			["disk reserve", ["HD Backup", true]], ["disk remove", ["HD Backup"]],
		]);
		await expect(run("camera", "Gate", "--audio", "invalid")).rejects.toThrow(/on or off/);
		await expect(run("computer", "invalid")).rejects.toThrow(/Unknown computer command/);
		await expect(run("invalid")).rejects.toThrow(/Unknown command/);
	} finally {
		send.mockRestore();
	}
});
