import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTunnel, readFailure, sshArguments, writeIdentity } from "../src/server/outside/tunnel";

class Process extends EventEmitter {
	stderr = new EventEmitter();
	killed = false;
	kill() {
		this.killed = true;
		queueMicrotask(() => this.emit("exit", null));
		return true;
	}
	say(text: string) {
		this.stderr.emit("data", Buffer.from(text));
	}
	end(text = "") {
		if (text) this.say(text);
		this.emit("exit", 255);
	}
}
const SUCCESS = "debug1: remote forward success for: listen /var/lib/mylocalcam-bridge/door/home.sock:-2, connect /s:-2\r\n";
const link = { address: "203.0.113.10", port: 2222, hostKey: "AAAAhost", key: "PRIVATE\n" };
let folder: string;
let started: { args: string[]; process: Process }[];
let said: { code: number | null; output: string };
let questions: string[][];
let changed: ReturnType<typeof vi.fn<() => void>>;
function open() {
	return createTunnel({
		link,
		folder,
		socket: "/run/x/fora.sock",
		spawn(args) {
			const process = new Process();
			started.push({ args, process });
			return process as unknown as ChildProcess;
		},
		async ask(args) {
			questions.push(args);
			return said;
		},
		changed,
	});
}
const last = () => started[started.length - 1].process;

beforeEach(() => {
	vi.useFakeTimers();
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-fora-"));
	started = [];
	questions = [];
	said = { code: 255, output: "" };
	changed = vi.fn<() => void>();
});
afterEach(() => {
	vi.useRealTimers();
	rmSync(folder, { recursive: true });
});

it("never reads the settings of the user nor accepts another identity", () => {
	const args = sshArguments(link, { key: "/k", known: "/h" }, "/s");
	const options = args.flatMap((value, index) => (args[index - 1] === "-o" ? [value] : []));
	expect(args.slice(0, 2)).toEqual(["-F", "none"]);
	expect(options).toEqual(
		expect.arrayContaining(["BatchMode=yes", "IdentitiesOnly=yes", "IdentityFile=/k", "StrictHostKeyChecking=yes", "UserKnownHostsFile=/h", "GlobalKnownHostsFile=none", "HostKeyAlgorithms=ssh-ed25519", "ExitOnForwardFailure=yes", "ServerAliveInterval=15", "ServerAliveCountMax=3", "ConnectTimeout=15"]),
	);
	expect(args[args.indexOf("-p") + 1]).toBe("2222");
	expect(args.slice(-3)).toEqual(["-R", "/var/lib/mylocalcam-bridge/door/home.sock:/s", "mylocalcam-bridge@203.0.113.10"]);
});
it("is connected only when the other side opens the port", async () => {
	const tunnel = open();
	expect(tunnel.status()).toBe("connecting");
	last().say("debug1: Authentication succeeded (publickey).\r\n");
	expect(tunnel.status()).toBe("connecting");
	last().say(SUCCESS.slice(0, 20));
	last().say(SUCCESS.slice(20));
	expect(tunnel.status()).toBe("connected");
	expect(tunnel.failure()).toBeNull();
	expect(changed).toHaveBeenCalledOnce();
	await tunnel.stop();
});
it("learns the version of the other side through a connection of its own", async () => {
	said = { code: 0, output: "0.53.0\n" };
	const tunnel = open();
	tunnel.askVersion();
	expect(questions).toEqual([]);
	expect(tunnel.version()).toBeUndefined();
	last().say(SUCCESS);
	await vi.advanceTimersByTimeAsync(0);
	expect(tunnel.version()).toBe("0.53.0");
	expect(changed).toHaveBeenCalledTimes(2);
	expect(questions[0].slice(0, 2)).toEqual(["-F", "none"]);
	expect(questions[0]).not.toContain("-R");
	expect(questions[0].at(-1)).toBe("mylocalcam-bridge@203.0.113.10");
	// Whoever looks at the screen all the time does not open a connection each time.
	said = { code: 0, output: "0.54.0\n" };
	tunnel.askVersion();
	expect(questions).toHaveLength(1);
	await vi.advanceTimersByTimeAsync(60_000);
	tunnel.askVersion();
	await vi.advanceTimersByTimeAsync(0);
	expect(tunnel.version()).toBe("0.54.0");
	// A question without an answer changes nothing.
	said = { code: 255, output: "" };
	await vi.advanceTimersByTimeAsync(60_000);
	tunnel.askVersion();
	await vi.advanceTimersByTimeAsync(0);
	expect(tunnel.version()).toBe("0.54.0");
	expect(changed).toHaveBeenCalledTimes(3);
	await tunnel.stop();
});
it.each([
	["an old package, whose key only says no", { code: 1, output: "" }, null],
	["an answer that is not a version", { code: 0, output: "0.53.0; <b>" }, undefined],
	["a connection that failed", { code: 255, output: "" }, undefined],
	["a question that took too long", { code: null, output: "" }, undefined],
])("understands %s", async (_what, answer, version) => {
	said = answer;
	const tunnel = open();
	last().say(SUCCESS);
	await vi.advanceTimersByTimeAsync(0);
	expect(tunnel.version()).toBe(version);
	await tunnel.stop();
});
it.each([
	[22, "203.0.113.10"],
	[2222, "[203.0.113.10]:2222"],
])("writes the identity as ssh looks for it in port %i", (port, host) => {
	const { files, remove } = writeIdentity({ ...link, port }, folder, "x");
	expect(readFileSync(files.known, "utf8")).toBe(`${host} ssh-ed25519 AAAAhost\n`);
	remove();
});
it("keeps the identity of the other side in the file it compares", async () => {
	const tunnel = open();
	const known = started[0].args.find((value) => value.startsWith("UserKnownHostsFile="))?.split("=")[1] ?? "";
	const key = started[0].args.find((value) => value.startsWith("IdentityFile="))?.split("=")[1] ?? "";
	expect(readFileSync(known, "utf8")).toBe("[203.0.113.10]:2222 ssh-ed25519 AAAAhost\n");
	expect(readFileSync(key, "utf8")).toBe("PRIVATE\n");
	await tunnel.stop();
	expect(existsSync(key)).toBe(false);
	expect(readdirSync(folder)).toEqual([]);
});
it.each([
	["Host key verification failed.", "identity"],
	["mylocalcam-bridge@203.0.113.10: Permission denied (publickey).", "refused"],
	["Error: remote port forwarding failed for listen port 18443", "busy"],
	["ssh: connect to host 203.0.113.10 port 22: Connection timed out", "unreachable"],
	["", "unreachable"],
])("understands %s", (text, failure) => expect(readFailure(text)).toBe(failure));
it("waits longer after each failure", async () => {
	const tunnel = open();
	for (const [index, wait] of [1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000].entries()) {
		last().end();
		await vi.advanceTimersByTimeAsync(wait - 1);
		expect(started).toHaveLength(index + 1);
		await vi.advanceTimersByTimeAsync(1);
		expect(started).toHaveLength(index + 2);
	}
	expect(tunnel.failure()).toBe("unreachable");
	await tunnel.stop();
});
it("comes back at once after a good connection, even with the old one still open there", async () => {
	const tunnel = open();
	last().end();
	await vi.advanceTimersByTimeAsync(1000);
	last().say(SUCCESS);
	await vi.advanceTimersByTimeAsync(60_000);
	last().end("Timeout, server 203.0.113.10 not responding.");
	expect(tunnel.status()).toBe("connecting");
	await vi.advanceTimersByTimeAsync(1000);
	last().end("Error: remote port forwarding failed for listen port 18443");
	expect(tunnel.failure()).toBe("busy");
	await vi.advanceTimersByTimeAsync(2000);
	last().say(SUCCESS);
	expect(tunnel.status()).toBe("connected");
	expect(tunnel.failure()).toBeNull();
	await tunnel.stop();
});
it.each(["Host key verification failed.", "Permission denied (publickey)."])("does not insist after: %s", async (text) => {
	const tunnel = open();
	last().end(text);
	await vi.advanceTimersByTimeAsync(59_999);
	expect(started).toHaveLength(1);
	await vi.advanceTimersByTimeAsync(1);
	expect(started).toHaveLength(2);
	await tunnel.stop();
});
it("says when the ssh program is missing", async () => {
	const tunnel = open();
	last().emit("error", Object.assign(new Error("spawn ssh ENOENT"), { code: "ENOENT" }));
	expect(tunnel.failure()).toBe("no-ssh");
	await tunnel.stop();
});
it("stops for good", async () => {
	const tunnel = open();
	const process = last();
	await tunnel.stop();
	expect(process.killed).toBe(true);
	await vi.advanceTimersByTimeAsync(120_000);
	expect(started).toHaveLength(1);
});
it("stops while it waits to try again", async () => {
	const tunnel = open();
	last().end();
	await tunnel.stop();
	await vi.advanceTimersByTimeAsync(120_000);
	expect(started).toHaveLength(1);
});
