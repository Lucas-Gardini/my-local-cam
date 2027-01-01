import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openCipher } from "../src/server/key";
import { openOutside } from "../src/server/outside";

const code = (name = "cameras.exemplo.com") =>
	`mlcb1:203.0.113.10:22:${name}:AAAAC3NzaC1lZDI1NTE5AAAAI${"a".repeat(43)}:b3BlbnNzaC1rZXktdjEA${"B".repeat(340)}`;
let folder: string;
let running: number;
let changed: ReturnType<typeof vi.fn<() => void>>;
let enroll: ReturnType<typeof vi.fn<() => Promise<void>>>;
const opened: ReturnType<typeof openOutside>[] = [];
function open() {
	const outside = openOutside({
		data: path.join(folder),
		run: folder,
		cipher: openCipher(path.join(folder, "chave"), false),
		changed,
		log: () => {},
		enroll,
		createKey: async () => ({ key: "OWN-PRIVATE-KEY\n", publicKey: "ssh-ed25519 AAAAown" }),
		spawn() {
			running++;
			const process = Object.assign(new EventEmitter(), {
				stderr: new EventEmitter(),
				kill() {
					running--;
					queueMicrotask(() => process.emit("exit", null));
				},
			});
			return process as unknown as ChildProcess;
		},
	});
	opened.push(outside);
	return outside;
}
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-vinculo-"));
	running = 0;
	changed = vi.fn<() => void>();
	enroll = vi.fn<() => Promise<void>>(async () => {});
});
afterEach(async () => {
	for (const outside of opened.splice(0)) await outside.dispose();
	rmSync(folder, { recursive: true });
});

it("is off, with nothing open, until somebody links it", async () => {
	const outside = open();
	await outside.ready;
	expect(outside.state()).toEqual({ link: null, enabled: false, status: "off", failure: null });
	expect(running).toBe(0);
	expect(readdirSync(folder)).toEqual(["chave"]);
	expect((await outside.enable(true)).enabled).toBe(false);
	expect(running).toBe(0);
});
it("links, turns on and keeps the connection closed in the disk", async () => {
	const outside = open();
	expect(await outside.link(code())).toEqual({ link: { name: "cameras.exemplo.com" }, enabled: true, status: "connecting", failure: null });
	expect(running).toBe(1);
	const saved = readFileSync(path.join(folder, "fora.json"), "utf8");
	expect(saved).not.toMatch(/203\.0\.113\.10|OWN-PRIVATE-KEY|AAAAC3/);
	await outside.dispose();
	expect(running).toBe(0);
	const again = open();
	await again.ready;
	expect(again.state().status).toBe("connecting");
	expect(running).toBe(1);
});
it("keeps the link that works when the new code fails", async () => {
	const outside = open();
	await outside.link(code());
	const before = readFileSync(path.join(folder, "fora.json"), "utf8");
	await expect(outside.link("qualquer coisa")).rejects.toThrow(/código/i);
	enroll.mockRejectedValueOnce(new Error("vencido"));
	await expect(outside.link(code("outro.exemplo.com"))).rejects.toThrow("vencido");
	expect(readFileSync(path.join(folder, "fora.json"), "utf8")).toBe(before);
	expect(outside.state().link?.name).toBe("cameras.exemplo.com");
	expect(running).toBe(1);
});
it("turns off and on without a new code", async () => {
	const outside = open();
	await outside.link(code());
	expect((await outside.enable(false)).status).toBe("off");
	expect(running).toBe(0);
	expect((await outside.enable(true)).status).toBe("connecting");
	expect(running).toBe(1);
});
it("goes on as it was when the disk refuses the change", async () => {
	const outside = open();
	await outside.link(code());
	mkdirSync(path.join(folder, "fora.json.parcial"));
	changed.mockClear();
	await expect(outside.enable(false)).rejects.toThrow();
	expect(running).toBe(1);
	expect(outside.state()).toMatchObject({ enabled: true, status: "connecting" });
	expect(changed).toHaveBeenCalled();
});
it("leaves nothing half open when the connection cannot start", async () => {
	const outside = open();
	await outside.link(code());
	await outside.enable(false);
	mkdirSync(path.join(folder, "fora-chave"));
	await expect(outside.enable(true)).rejects.toThrow();
	expect(outside.state().status).toBe("off");
	rmSync(path.join(folder, "fora-chave"), { recursive: true });
	expect((await outside.enable(true)).status).toBe("connecting");
});
it("forgets the secret", async () => {
	const outside = open();
	await outside.link(code());
	expect(await outside.forget()).toEqual({ link: null, enabled: false, status: "off", failure: null });
	expect(running).toBe(0);
	expect(JSON.parse(readFileSync(path.join(folder, "fora.json"), "utf8"))).toEqual({ enabled: false, link: null });
});
it.each(["{", '{"enabled":true,"link":{"name":"a.b","secret":"xx"}}', '{"enabled":1,"link":3}'])("a damaged file does not stop the server: %s", async (contents) => {
	writeFileSync(path.join(folder, "fora.json"), contents);
	const outside = open();
	await outside.ready;
	expect(outside.state().status).toBe("off");
	expect(running).toBe(0);
	expect(existsSync(path.join(folder, "fora.json.danificado"))).toBe(true);
	expect((await outside.link(code())).status).toBe("connecting");
});
