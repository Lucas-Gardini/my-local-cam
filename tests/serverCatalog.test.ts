import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Catalog, dayOf, openCatalog } from "../src/server/recording/catalog";
import { GB, toDelete } from "../src/server/recording/cleanup";
import { FragmentReader } from "../src/server/recording/fragments";
import { fragment, opening } from "./support/mp4";

let root: string;
let catalog: Catalog;
beforeEach(async () => {
	root = mkdtempSync(path.join(tmpdir(), "mylocalcam-catalogo-"));
	catalog = await openCatalog(root);
});
afterEach(() => rmSync(root, { recursive: true, maxRetries: 5 }));

const noon = new Date(2026, 11, 30, 12).getTime();
async function record(camera: string, from: number, finish = true) {
	const reader = new FragmentReader();
	reader.feed(opening());
	const segment = await catalog.open(camera, from, reader.init ?? expect.fail());
	await segment.write(reader.feed(fragment(1, 90_000 * 60, `${camera}-${from}`)));
	if (finish) await catalog.close(segment);
	else await segment.abandon();
}
const list = (from: Catalog) => from.cameras().flatMap((camera) => from.list(camera).map((segment) => [camera, segment.from - noon, segment.to - noon]));

it("keeps each camera and day in its folder and finds a period", async () => {
	await record("portao", noon);
	await record("portao", noon + 60_000);
	await record("portao", noon + 24 * 3_600_000);
	await record("garagem", noon);
	expect(readdirSync(path.join(root, "portao")).sort()).toEqual(["2026-12-30", "2026-12-31"]);
	expect(dayOf(noon)).toBe("2026-12-30");
	expect(catalog.list("portao", noon + 60_000, noon + 90_000).map(({ from }) => from - noon)).toEqual([60_000]);
	expect(catalog.list("portao", noon + 59_000, noon + 61_000)).toHaveLength(2);
	expect(catalog.list("outra")).toEqual([]);
	expect(catalog.used()).toBe(4 * catalog.list("portao")[0].size + 1);
	expect(readFileSync(catalog.path(catalog.list("portao")[0])).length).toBe(catalog.list("portao")[0].size);
});

it("rebuilds a lost, damaged or outdated index from the files", async () => {
	for (const at of [0, 60_000, 120_000]) await record("portao", noon + at);
	const before = list(catalog);
	const day = path.join(root, "portao", "2026-12-30");
	const index = path.join(day, "indice.jsonl");
	const saved = readFileSync(index, "utf8");
	for (const broken of [null, saved.slice(0, -30), `${saved}lixo\n`, `${saved.split("\n")[0]}\n`]) {
		if (broken === null) rmSync(index);
		else writeFileSync(index, broken);
		expect(list(await openCatalog(root))).toEqual(before);
	}
	// After a cut line, what is added next must not be glued to it.
	writeFileSync(index, saved.slice(0, -30));
	catalog = await openCatalog(root);
	await record("portao", noon + 180_000);
	expect(list(await openCatalog(root))).toHaveLength(4);
	rmSync(catalog.path(catalog.list("portao")[0]));
	writeFileSync(path.join(day, "anotações.txt"), "do usuário");
	expect(list(await openCatalog(root))).toEqual([...before.slice(1), ["portao", 180_000, 240_000]]);
});

it("finishes what a power failure interrupted", async () => {
	await record("portao", noon, false);
	catalog = await openCatalog(root);
	expect(list(catalog)).toEqual([["portao", 0, 60_000]]);
	expect(readdirSync(path.join(root, "portao", "2026-12-30")).sort()).toEqual(["20261230T" + new Date(noon).toISOString().slice(11, 13) + "0000000Z.mp4", "indice.jsonl"]);
});

it("goes on without a file that the disk cannot read", async () => {
	await record("portao", noon);
	// A folder with the name of a video fails like a bad sector would.
	mkdirSync(path.join(root, "portao", "2026-12-30", "20261230T200000000Z.gravando.mp4"));
	expect(list(await openCatalog(root))).toEqual(list(catalog));
});

it("removes only its own files, and the folders left empty", async () => {
	await record("portao", noon);
	await record("portao", noon + 60_000);
	const [first, second] = catalog.list("portao");
	await catalog.remove(first);
	expect(catalog.list("portao")).toEqual([second]);
	rmSync(catalog.path(second));
	await catalog.remove(second);
	expect(catalog.used()).toBe(0);
	expect(readdirSync(root)).toEqual([]);
	await record("portao", noon);
	appendFileSync(path.join(root, "portao", "2026-12-30", "nota.txt"), "do usuário");
	await catalog.remove(catalog.list("portao")[0]);
	expect(readdirSync(path.join(root, "portao", "2026-12-30"))).toContain("nota.txt");
});

it("does not create the folder of a disk that is not there", async () => {
	renameSync(root, `${root}-fora`);
	await expect(record("portao", noon)).rejects.toThrow(/ENOENT/);
	renameSync(`${root}-fora`, root);
});

const segment = (camera: string, from: number, size = GB) => ({ camera, day: "", file: "", from, to: from + 1, size, video: null, audio: null });
const base = { free: 100 * GB, total: 1000 * GB, limit: null, used: 0, isProtected: () => false };

it("deletes the oldest of any camera below 5% or 10 GB free, whichever is more", () => {
	const segments = [segment("a", 3), segment("b", 1), segment("a", 2)];
	expect(toDelete({ ...base, segments })).toEqual({ remove: [], stuck: false });
	expect(toDelete({ ...base, free: 48.5 * GB, segments }).remove.map(({ from }) => from)).toEqual([1, 2]);
	expect(toDelete({ ...base, total: 100 * GB, free: 9.5 * GB, segments }).remove.map(({ from }) => from)).toEqual([1]);
});

it("skips what is protected and says when nothing else can go", () => {
	const segments = [segment("a", 1), segment("a", 2)];
	expect(toDelete({ ...base, free: 49.5 * GB, segments, isProtected: ({ from }) => from === 1 })).toMatchObject({ remove: [{ from: 2 }], stuck: false });
	expect(toDelete({ ...base, free: 40 * GB, segments, isProtected: () => true })).toEqual({ remove: [], stuck: true });
});

it("respects the limit given to the disk of the system", () => {
	const segments = [segment("a", 1), segment("a", 2), segment("a", 3)];
	expect(toDelete({ ...base, limit: 2 * GB, used: 3 * GB, segments }).remove.map(({ from }) => from)).toEqual([1]);
});
