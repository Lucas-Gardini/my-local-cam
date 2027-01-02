import type { ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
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
function open(port = 0) {
	const outside = openOutside({
		data: path.join(folder),
		run: folder,
		cipher: openCipher(path.join(folder, "chave"), false),
		shown: { cameras: () => [], known: () => ["a", "b"], layouts: () => [], local: () => null, bridgeUrl: () => "ws://127.0.0.1:1" },
		home: { port, host: "127.0.0.1", webrtcPort: 1, address: async () => "192.168.0.10" },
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
	expect(outside.state()).toEqual({ link: null, enabled: false, status: "off", failure: null, direct: null, devices: [], pairing: null });
	expect(running).toBe(0);
	expect(readdirSync(folder)).toEqual(["chave"]);
	expect((await outside.enable(true)).enabled).toBe(false);
	expect(running).toBe(0);
});
it("links, turns on and keeps the connection closed in the disk", async () => {
	const outside = open();
	expect(await outside.link(code())).toEqual({ link: { name: "cameras.exemplo.com" }, enabled: true, status: "connecting", failure: null, direct: expect.any(Number), devices: [], pairing: null });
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
it("goes on without the direct video when its port is taken", async () => {
	const taken = createServer().listen(0, "127.0.0.1");
	await once(taken, "listening");
	const outside = open((taken.address() as AddressInfo).port);
	expect(await outside.link(code())).toMatchObject({ status: "connecting", direct: null });
	taken.close();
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
	expect(await outside.forget()).toEqual({ link: null, enabled: false, status: "off", failure: null, direct: null, devices: [], pairing: null });
	expect(running).toBe(0);
	expect(JSON.parse(readFileSync(path.join(folder, "fora.json"), "utf8"))).toEqual({ enabled: false, link: null, devices: [] });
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

const PHONE = { id: "p", name: "iPhone", tokenHash: "x", lastSeen: Date.now(), cameraIds: ["a"] };
const devicesSaved = () => JSON.parse(readFileSync(path.join(folder, "fora.json"), "utf8")).devices;

it("opens the file of 0.50, which has no devices, and keeps the link", async () => {
	const first = open();
	await first.link(code());
	await first.dispose();
	const file = path.join(folder, "fora.json");
	const { devices: _, ...old } = JSON.parse(readFileSync(file, "utf8"));
	writeFileSync(file, JSON.stringify(old));
	const again = open();
	await again.ready;
	expect(again.state()).toMatchObject({ link: { name: "cameras.exemplo.com" }, status: "connecting" });
	expect(again.access.list()).toEqual([]);
});
it("a new code of the VPS keeps the phones, and forgetting it removes them", async () => {
	const first = open();
	await first.link(code());
	await first.dispose();
	const file = path.join(folder, "fora.json");
	writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), devices: [PHONE] }));
	const outside = open();
	await outside.link(code());
	await outside.enable(false);
	expect(devicesSaved()).toEqual([PHONE]);
	await outside.forget();
	expect(devicesSaved()).toEqual([]);
	expect(outside.access.list()).toEqual([]);
});

async function withPhone(cameraIds = ["a"]) {
	const outside = open();
	await outside.link(code());
	const { pairing } = await outside.pair(cameraIds);
	outside.access.redeem(pairing?.code ?? "", "iPhone", "203.0.113.1");
	return outside;
}
it("grants a phone only the chosen cameras", async () => {
	const outside = await withPhone(["a", "b"]);
	expect(outside.state()).toMatchObject({ pairing: null, devices: [{ name: "iPhone", cameraIds: ["a", "b"], lastAddress: "203.0.113.1", watching: false }] });
	expect(JSON.stringify(outside.state())).not.toContain("tokenHash");
});
it("a phone may only watch live until somebody says otherwise, also one granted before", async () => {
	const first = open();
	await first.link(code());
	await first.dispose();
	const file = path.join(folder, "fora.json");
	writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), devices: [PHONE] }));
	const outside = open();
	await outside.ready;
	const allowed = () => outside.state().devices.map(({ recordings, control }) => [recordings, control]);
	expect(allowed()).toEqual([[false, false]]);
	for (const permissions of [undefined, {}, { recordings: true }, { control: true }]) {
		const { pairing } = await outside.pair(["a"], permissions);
		outside.access.redeem(pairing?.code ?? "", "Android", "203.0.113.1");
	}
	expect(allowed()).toEqual([[false, false], [false, false], [false, false], [true, false], [false, true]]);
	await outside.changeDevice("p", { recordings: true });
	expect(allowed()[0]).toEqual([true, false]);
	// A change of something else leaves them as they are, and they are in the disk.
	await outside.changeDevice("p", { name: "Mãe", control: true });
	expect(devicesSaved()[0]).toMatchObject({ name: "Mãe", recordings: true, control: true });
	await outside.changeDevice("p", { recordings: false });
	expect(allowed()[0]).toEqual([false, true]);
});
it("does not create a code without cameras, with one that does not exist or while it is off", async () => {
	const outside = open();
	await expect(outside.pair(["a"])).rejects.toThrow(/desligado/);
	await outside.link(code());
	await expect(outside.pair([])).rejects.toThrow(/ao menos uma/);
	await expect(outside.pair(["a", "z"])).rejects.toThrow(/não encontrada/);
	expect(outside.state().pairing).toBeNull();
	await outside.pair(["a"]);
	expect((await outside.enable(false)).pairing).toBeNull();
	await expect(outside.pair(["a"])).rejects.toThrow(/desligado/);
});
it("changes a phone, and removes one or all of them", async () => {
	const outside = await withPhone();
	const [{ id }] = outside.state().devices;
	expect((await outside.changeDevice(id, { name: "Mãe", cameraIds: ["b"] })).devices).toMatchObject([{ id, name: "Mãe", cameraIds: ["b"] }]);
	expect((await outside.changeDevice(id, { cameraIds: [] })).devices).toMatchObject([{ name: "Mãe", cameraIds: [] }]);
	await expect(outside.changeDevice(id, { cameraIds: ["z"] })).rejects.toThrow(/não encontrada/);
	await expect(outside.changeDevice("outro", { name: "x" })).rejects.toThrow(/Aparelho/);
	expect((await outside.revoke(id)).devices).toEqual([]);
	for (const _ of [1, 2]) outside.access.redeem((await outside.pair(["a"])).pairing?.code ?? "", "iPhone", "203.0.113.1");
	await outside.pair(["a"]);
	expect(outside.state().devices).toHaveLength(2);
	// Also the code that nobody has used yet.
	expect(await outside.revoke(null)).toMatchObject({ devices: [], pairing: null });
});
it("removes at once, also while the VPS makes another change wait", async () => {
	const outside = await withPhone(["a", "b"]);
	let finish = () => {};
	enroll.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
	const linking = outside.link(code());
	const [{ id }] = outside.state().devices;
	expect((await outside.changeDevice(id, { cameraIds: ["b"] })).devices[0].cameraIds).toEqual(["b"]);
	expect((await outside.revoke(id)).devices).toEqual([]);
	await vi.waitFor(() => expect(enroll).toHaveBeenCalledTimes(2));
	finish();
	expect((await linking).devices).toEqual([]);
});
it("finds a phone by its name or its ID, and never guesses between two", async () => {
	const { findDevice } = await import("../src/server/outside/devices");
	const list = [{ id: "1", name: "iPhone" }, { id: "2", name: "iphone" }, { id: "3", name: "TV" }];
	expect(findDevice(list, "tv").id).toBe("3");
	expect(findDevice(list, "2").id).toBe("2");
	expect(() => findDevice(list, "iPhone")).toThrow(/1, 2/);
	expect(() => findDevice(list, "x")).toThrow(/No device/);
});
it("takes as a permission only true or false", async () => {
	const { changeOutsideDeviceSchema, outsidePermissionsSchema } = await import("@shared/schemas");
	expect(changeOutsideDeviceSchema.parse({ recordings: true, control: false })).toEqual({ recordings: true, control: false });
	for (const input of [{ recordings: "true" }, { control: 1 }, { admin: true }]) {
		expect(changeOutsideDeviceSchema.safeParse(input).success).toBe(false);
		expect(outsidePermissionsSchema.safeParse(input).success).toBe(false);
	}
});
