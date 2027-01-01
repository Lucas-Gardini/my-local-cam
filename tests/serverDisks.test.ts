import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { open as openFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openCatalog } from "../src/server/recording/catalog";
import { GB } from "../src/server/recording/cleanup";
import { createDisks, mountPoints, ownFolder } from "../src/server/recording/disks";
import { place } from "../src/server/recording/placement";
import type { DiskSettings } from "../src/server/recording/settings";

const disk = (name: string, capacity: number, reserve = false) => ({ name, capacity: capacity * GB, reserve });
const cameras = (...ids: string[]) => ids.map((id) => ({ id, disk: null as string | null }));
const all = (disks: { name: string }[]) => new Set(disks.map(({ name }) => name));
const plan = (...args: Parameters<typeof place>) => Object.fromEntries(place(...args));

it("shares the cameras by the size of the disks, always the same way", () => {
	const disks = [disk("grande", 500), disk("pequeno", 250)];
	const once = plan(cameras("a", "b", "c"), disks, all(disks));
	expect(Object.values(once).sort()).toEqual(["grande", "grande", "pequeno"]);
	expect(plan(cameras("c", "a", "b"), disks.toReversed(), all(disks))).toEqual(once);
	expect(plan([{ id: "a", disk: "pequeno" }, ...cameras("b", "c")], disks, all(disks))).toMatchObject({ a: "pequeno", b: "grande", c: "grande" });
	expect(plan([{ id: "a", disk: "removido" }], disks, all(disks))).toEqual({ a: "grande" });
	expect(plan(cameras("a"), [], new Set())).toEqual({ a: null });
});

it("uses the reserve only when another disk fails, also for a camera with a fixed disk", () => {
	const disks = [disk("um", 500), disk("dois", 500), disk("reserva", 250, true)];
	const list = [{ id: "a", disk: "um" }, ...cameras("b", "c")];
	expect(Object.values(plan(list, disks, all(disks)))).not.toContain("reserva");
	expect(plan(list, disks, new Set(["dois", "reserva"])).a).toBe("reserva");
	expect(plan(list, disks, new Set(["dois"])).a).toBe("dois");
	expect(plan(list, disks, new Set())).toEqual({ a: null, b: null, c: null });
	expect(plan(cameras("a"), [disks[2]], new Set(["reserva"]))).toEqual({ a: "reserva" });
	expect(plan([{ id: "a", disk: "reserva" }], disks, all(disks))).toEqual({ a: "reserva" });
});

it("reads the mounted folders, with spaces in their names", () => {
	expect(mountPoints("36 35 98:0 / / rw - ext4 /dev/sda1 rw\n40 36 8:1 / /srv/mylocalcam/meu\\040hd rw - ext4 /dev/sdb1 rw\n")).toEqual(["/", "/srv/mylocalcam/meu hd"]);
});

let base: string;
let mounted: string[];
let saved: DiskSettings[];
let free = 400 * GB;
const settle = async (disks: ReturnType<typeof createDisks>) => disks.inspect();
const open = (extra = {}) =>
	createDisks({
		read: () => saved,
		write: (next) => {
			saved = next;
		},
		mounts: async () => mounted,
		space: async () => ({ free, total: 500 * GB }),
		log: () => {},
		changed: () => {},
		returnAfter: 0,
		...extra,
	});
beforeEach(() => {
	base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "mylocalcam-discos-")));
	for (const name of ["um", "dois"]) mkdirSync(path.join(base, name, "MyLocalCam"), { recursive: true });
	mounted = [path.join(base, "um"), path.join(base, "dois")];
	saved = [];
	free = 400 * GB;
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("accepts a mounted disk whole, and a plain folder only with a limit", async () => {
	const disks = open();
	expect(await disks.add(path.join(base, "um"), null)).toMatchObject({ name: "um", limit: null, reserve: false, capacity: 500 * GB });
	expect(JSON.parse(readFileSync(path.join(base, "um/MyLocalCam/disco.json"), "utf8")).id).toBe(saved[0].id);
	mounted = [path.join(base, "um")];
	await expect(disks.add(path.join(base, "dois"), null)).rejects.toThrow(/--limit/);
	expect(await disks.add(path.join(base, "dois"), 40 * GB)).toMatchObject({ name: "dois", limit: 40 * GB, capacity: 40 * GB });
	await expect(disks.add(path.join(base, "um"), null)).rejects.toThrow(/already/);
	await expect(disks.add(path.join(base, "nada"), 40 * GB)).rejects.toThrow(/does not exist/);
	expect([...disks.healthy()]).toEqual(["um", "dois"]);
});

it("takes disks from any place, also through a link, and tells apart the ones with the same name", async () => {
	const other = path.join(base, "outro/lugar/um");
	mkdirSync(other, { recursive: true });
	symlinkSync(path.join(base, "dois"), path.join(base, "atalho"), "junction");
	mounted.push(other);
	const disks = open();
	await disks.add(path.join(base, "um"), null);
	expect(await disks.add(other, null)).toMatchObject({ name: "um-2", folder: other });
	await expect(disks.add(other, null)).rejects.toThrow(/already/);
	expect(await disks.add(path.join(base, "atalho"), null)).toMatchObject({ name: "dois", folder: path.join(base, "dois") });
	expect([...disks.healthy()]).toEqual(["um", "um-2", "dois"]);
});

it("recognizes its own folder, and never takes one with other files", () => {
	const own = path.join(base, "um/MyLocalCam");
	expect(ownFolder(own)).toBe(true);
	expect(ownFolder(path.join(base, "nada"))).toBe(true);
	writeFileSync(path.join(own, "trabalho.txt"), "");
	expect(ownFolder(own)).toBe(false);
	writeFileSync(path.join(own, "disco.json"), "{}");
	expect(ownFolder(own)).toBe(true);
	symlinkSync(own, path.join(base, "dois/atalho"), "junction");
	expect(ownFolder(path.join(base, "dois/atalho"))).toBe(false);
});

it("does not write where the disk was not mounted, and comes back with it", async () => {
	const disks = open();
	await disks.add(path.join(base, "um"), null);
	mounted = [];
	await settle(disks);
	expect(disks.healthy().size).toBe(0);
	expect(disks.catalog("um")).toBeNull();
	expect(disks.describe()[0].problem).toMatch(/not mounted/);
	mounted = [path.join(base, "um")];
	await settle(disks);
	expect(disks.healthy().has("um")).toBe(true);
});

it("refuses another disk mounted in the same place", async () => {
	await open().add(path.join(base, "um"), null);
	writeFileSync(path.join(base, "um/MyLocalCam/disco.json"), '{"id":"outro"}');
	const disks = open();
	await settle(disks);
	expect(disks.describe()[0].problem).toMatch(/different disk/);
	renameSync(path.join(base, "um/MyLocalCam"), path.join(base, "um/x"));
	await settle(disks);
	expect(disks.describe()[0].problem).toMatch(/identifier/);
	expect(readdirSync(path.join(base, "um"))).toEqual(["x"]);
});

it("leaves a disk that failed, and tries it again only after it writes", async () => {
	const disks = open({ returnAfter: 50 });
	await disks.add(path.join(base, "um"), null);
	disks.failed("um", new Error("EIO: i/o error"));
	expect(disks.healthy().size).toBe(0);
	await settle(disks);
	expect(disks.healthy().size).toBe(0);
	await new Promise((resolve) => setTimeout(resolve, 60));
	await settle(disks);
	expect(disks.healthy().has("um")).toBe(true);
});

it("a late failure of a disk already gone does not delay its return", async () => {
	const disks = open({ returnAfter: 60_000 });
	await disks.add(path.join(base, "um"), null);
	mounted = [];
	await settle(disks);
	disks.failed("um", new Error("ENOENT: rename"));
	expect(disks.describe()[0].problem).toMatch(/not mounted/);
	mounted = [path.join(base, "um")];
	await settle(disks);
	expect(disks.healthy().has("um")).toBe(true);
});

it("reads what is in a disk only once, however long it takes", async () => {
	let finish = () => {};
	const load = vi.fn(async (root: string) => {
		await new Promise<void>((resolve) => {
			finish = resolve;
		});
		return openCatalog(root);
	});
	await open().add(path.join(base, "um"), null);
	const disks = open({ load });
	const first = settle(disks);
	await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
	await settle(disks);
	expect(load).toHaveBeenCalledTimes(1);
	finish();
	await first;
	expect(disks.healthy().has("um")).toBe(true);
});

it("does not wait forever for a disk that hangs", async () => {
	const mounts = vi.fn(async () => mounted);
	const disks = open({ patience: 30, mounts });
	await disks.add(path.join(base, "um"), null);
	mounts.mockImplementation(() => new Promise(() => {}));
	await settle(disks);
	expect(disks.describe()[0].problem).toMatch(/respond/);
	const asked = mounts.mock.calls.length;
	await settle(disks);
	expect(mounts.mock.calls.length).toBe(asked);
});

it("removing or changing a disk keeps its video", async () => {
	const disks = open();
	await disks.add(path.join(base, "um"), null);
	writeFileSync(path.join(base, "um/MyLocalCam/video"), "x");
	await disks.setReserve("um", true);
	expect(saved[0].reserve).toBe(true);
	await disks.remove("um");
	expect(saved).toEqual([]);
	expect(readdirSync(path.join(base, "um/MyLocalCam"))).toContain("video");
	// The same disk added again keeps its identity.
	const { id } = JSON.parse(readFileSync(path.join(base, "um/MyLocalCam/disco.json"), "utf8"));
	expect((await disks.add(path.join(base, "um"), null)).id).toBe(id);
});

it("keeps a damaged disk identity untouched and out of the recording pool", async () => {
	const file = path.join(mounted[0], "MyLocalCam", "disco.json");
	writeFileSync(file, "{}");
	await expect(open().add(mounted[0], null)).rejects.toThrow(/Invalid disk identity/);
	expect(saved).toEqual([]);
	expect(readFileSync(file, "utf8")).toBe("{}");
});

it("never truncates an existing file when probing disk writability", async () => {
	const file = path.join(mounted[0], "MyLocalCam", ".teste");
	writeFileSync(file, "keep");
	await open().add(mounted[0], null);
	expect(readFileSync(file, "utf8")).toBe("keep");
});

it("leaves no probe behind in a disk that refuses to write", async () => {
	const disks = open();
	await disks.add(path.join(base, "um"), null);
	disks.failed("um", new Error("EIO"));
	const handle = await openFile(path.join(base, "amostra"), "w");
	await handle.close();
	const sync = vi.spyOn(Object.getPrototypeOf(handle), "sync").mockRejectedValue(new Error("EIO"));
	try {
		await settle(disks);
		await settle(disks);
		expect(sync).toHaveBeenCalledTimes(2);
	} finally {
		sync.mockRestore();
	}
	expect(disks.healthy().size).toBe(0);
	expect(readdirSync(path.join(base, "um/MyLocalCam")).filter((name) => name.startsWith(".teste"))).toEqual([]);
});
