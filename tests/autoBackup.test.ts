import path from "node:path";
import { beforeEach, expect, it } from "vitest";
import { createAutoBackup, NO_FOLDER, type StoredAutoBackup } from "../src/main/backup/autoBackup";
import { open, seal } from "../src/main/settings/portable";

const HOUR = 60 * 60_000;
const PASSWORD = "senha-das-copias";
let stored: StoredAutoBackup | undefined;
let contents: string;
let now: Date;
let folders: Map<string, Map<string, string>>;
let locked: boolean;
let broken: boolean;
const place = (file: string) => folders.get(path.dirname(file)) as Map<string, string>;
const copies = (folder = "D") => [...(folders.get(folder)?.keys() ?? [])];
let backup: ReturnType<typeof createAutoBackup>;

beforeEach(() => {
	stored = undefined;
	contents = '{"cameras":["segredo"]}';
	now = new Date(2026, 11, 1, 10, 0, 0);
	folders = new Map([
		["D", new Map([["mylocalcam-backup-2020-01-01.json", ""], ["mylocalcam-auto-ffffff-2020-01-01-000000.json", ""]])],
		["E", new Map()],
	]);
	locked = false;
	broken = false;
	backup = createAutoBackup({
		read: () => stored,
		write: (value) => {
			stored = value;
		},
		vault: {
			encrypt: (text) => Buffer.from(text).toString("base64"),
			decrypt: (text) => Buffer.from(text, "base64").toString(),
		},
		contents: () => contents,
		seal: async (text, password) => JSON.stringify(await seal(text, password)),
		files: {
			exists: async (folder) => folders.has(folder),
			write: async (file, text) => {
				if (broken) throw new Error("cheio");
				place(file).set(path.basename(file), text);
			},
			list: async (folder) => copies(folder),
			remove: async (file) => {
				place(file).delete(path.basename(file));
			},
		},
		isLocked: () => locked,
		changed: () => {},
		now: () => now,
	});
});
const later = (hours: number) => {
	now = new Date(now.getTime() + hours * HOUR);
};

it("makes the first copy at once, readable only with the password", async () => {
	await backup.enable("D", PASSWORD);
	const [text] = [...place("D/x").values()].slice(-1);
	expect(text).not.toContain("segredo");
	expect(await open(JSON.parse(text), PASSWORD)).toBe(contents);
	expect(backup.state()).toMatchObject({ on: true, folder: "D", lastAt: now.getTime(), problem: null });
	expect(JSON.stringify(stored)).not.toContain(PASSWORD);
	await expect(backup.enable("D", "curta")).rejects.toThrow("10 caracteres");
});

it("copies again only after a change, and at most once a day", async () => {
	await backup.enable("E", PASSWORD);
	later(30);
	await backup.tick();
	expect(copies("E")).toHaveLength(1);
	contents = "{}";
	await backup.tick();
	expect(copies("E")).toHaveLength(2);
	contents = "[]";
	later(23);
	await backup.tick();
	expect(copies("E")).toHaveLength(2);
	later(1);
	await backup.tick();
	expect(copies("E")).toHaveLength(3);
});

it("keeps the five newest and touches nothing else in the folder", async () => {
	await backup.enable("D", PASSWORD);
	const [first] = copies().slice(-1);
	for (let i = 0; i < 6; i++) {
		later(1);
		await backup.runNow();
	}
	expect(copies()).toHaveLength(2 + 5);
	expect(copies()).not.toContain(first);
	expect(copies()).toContain("mylocalcam-backup-2020-01-01.json");
	expect(copies()).toContain("mylocalcam-auto-ffffff-2020-01-01-000000.json");
});

it("warns when the folder is gone, never creates it, and recovers", async () => {
	await backup.enable("E", PASSWORD);
	const disk = folders.get("E") as Map<string, string>;
	folders.delete("E");
	later(1);
	await backup.tick();
	expect(backup.state().problem).toBe(NO_FOLDER);
	expect(folders.has("E")).toBe(false);
	folders.set("E", disk);
	await backup.tick();
	expect(backup.state().problem).toBeNull();
});

it("tries again after a write that failed", async () => {
	await backup.enable("E", PASSWORD);
	broken = true;
	later(1);
	await backup.runNow();
	expect(backup.state().problem).toContain("gravar");
	broken = false;
	await backup.tick();
	expect(backup.state().problem).toBeNull();
	expect(copies("E")).toHaveLength(2);
});

it("a new folder gets its copy at once, with the same password", async () => {
	await backup.enable("D", PASSWORD);
	await backup.moveTo("E");
	const [text] = [...(folders.get("E") as Map<string, string>).values()];
	expect(await open(JSON.parse(text), PASSWORD)).toBe(contents);
});

it("does nothing while locked or turned off, and keeps the copies", async () => {
	await backup.enable("E", PASSWORD);
	contents = "{}";
	later(48);
	locked = true;
	await backup.tick();
	expect(copies("E")).toHaveLength(1);
	locked = false;
	backup.disable();
	await backup.tick();
	expect(copies("E")).toHaveLength(1);
	expect(stored).toBeUndefined();
});
