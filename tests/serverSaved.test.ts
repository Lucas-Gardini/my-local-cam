import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Protection } from "@shared/savedRecordings";
import { sendFile } from "../src/main/remote/sendFile";
import { type Catalog, openCatalog } from "../src/server/recording/catalog";
import { toDelete } from "../src/server/recording/cleanup";
import { FragmentReader } from "../src/server/recording/fragments";
import { createProtections } from "../src/server/recording/protections";
import { createSaved } from "../src/server/recording/saved";
import { fragment, opening } from "./support/mp4";

let base: string;
let one: Catalog;
let two: Catalog;
let stored: Protection[];
let protections: ReturnType<typeof createProtections>;
let saved: ReturnType<typeof createSaved>;
let capacity: number;
let current: { from: number; size: number } | null;
const cut = vi.fn(async () => {});
const at = (hour: number, minute = 0, day = 30) => new Date(2026, 11, day, hour, minute).getTime();
const MINUTE = 60_000;

/** `minutes` of video from this moment. */
async function record(catalog: Catalog, camera: string, from: number, minutes: number) {
	const reader = new FragmentReader();
	reader.feed(opening());
	const segment = await catalog.open(camera, from, reader.init ?? expect.fail());
	await segment.write(reader.feed(fragment(1, 90_000 * 60 * minutes, "x".repeat(1000))));
	return (await catalog.close(segment)) ?? expect.fail();
}
beforeEach(async () => {
	base = mkdtempSync(path.join(tmpdir(), "mylocalcam-rever-"));
	for (const name of ["um", "dois"]) mkdirSync(path.join(base, name));
	[one, two] = await Promise.all(["um", "dois"].map((name) => openCatalog(path.join(base, name))));
	stored = [];
	capacity = 1e9;
	current = null;
	cut.mockClear();
	const disks = () => [
		{ name: "um", catalog: one, capacity },
		{ name: "dois", catalog: two, capacity },
	];
	protections = createProtections({ read: () => stored, write: (next) => void (stored = next), disks });
	saved = createSaved({ catalogs: () => [one, two], protections, current: () => current, cut, now: () => at(15) });
});
afterEach(() => rmSync(base, { recursive: true, maxRetries: 5 }));

it("brings the day from every disk, with what crosses midnight", async () => {
	await record(one, "a", at(23, 58, 29), 5);
	await record(two, "a", at(10), 5);
	await record(one, "a", at(9), 5);
	await record(one, "b", at(9), 5);
	await record(one, "a", at(1, 0, 31), 5);
	current = { from: at(14, 58), size: 1 };
	const day = saved.day("a", "2026-12-30");
	expect(day.pieces.map(({ from }) => from)).toEqual([at(23, 58, 29), at(9), at(10)]);
	expect(day).toMatchObject({ start: at(0), end: at(0, 0, 31), today: "2026-12-30", oldest: "2026-12-29", recordingFrom: at(14, 58), now: at(15) });
	expect(saved.day("a", "2026-12-29")).toMatchObject({ recordingFrom: null });
	expect(saved.day("a", "2026-12-29").pieces).toHaveLength(1);
	expect(saved.day("c", "2026-12-30")).toMatchObject({ pieces: [], oldest: null });
	expect(JSON.stringify(day)).not.toContain(path.basename(base));
});

it("finds a file only by the camera and the name in the catalog", async () => {
	const { file } = await record(two, "a", at(10), 5);
	expect(saved.find("a", file)).toBe(path.join(base, "dois", "a", "2026-12-30", file));
	expect(saved.find("b", file)).toBeNull();
	expect(saved.find("a", `../a/${file}`)).toBeNull();
	expect(saved.find("a", "indice.jsonl")).toBeNull();
});

it("a protected period is not deleted, and one without video is refused", async () => {
	const first = await record(one, "a", at(9), 5);
	const second = await record(one, "a", at(9, 5), 5);
	const third = await record(one, "a", at(9, 10), 5);
	await saved.protect("a", at(9, 6), at(9, 7));
	const situation = { free: 0, total: 1e12, limit: null, used: 0, segments: one.all(), isProtected: protections.isProtected };
	expect(toDelete(situation)).toEqual({ remove: [first, third], stuck: true });
	expect(saved.day("a", "2026-12-30").protections).toEqual([expect.objectContaining({ from: at(9, 6), to: at(9, 7) })]);
	protections.remove(stored[0].id);
	expect(toDelete(situation).remove).toEqual([first, second, third]);

	await expect(saved.protect("a", at(12), at(12, 5))).rejects.toThrow(/Não há gravação/);
	await expect(saved.protect("b", at(9), at(9, 5))).rejects.toThrow(/Não há gravação/);
	await expect(saved.protect("a", at(9, 5), at(9))).rejects.toThrow();
	expect(stored).toEqual([]);
});

it("refuses to protect more than a quarter of the disk", async () => {
	const { size } = await record(one, "a", at(9), 5);
	await record(one, "a", at(9, 5), 5);
	await record(two, "a", at(9, 10), 5);
	capacity = size * 5;
	await saved.protect("a", at(9), at(9, 4));
	// The same file again costs nothing.
	await saved.protect("a", at(9, 1), at(9, 2));
	await expect(saved.protect("a", at(9, 6), at(9, 7))).rejects.toThrow(/25%/);
	// Another disk has its own room.
	await saved.protect("a", at(9, 11), at(9, 12));
	expect(stored).toHaveLength(3);
});

it("closes the file still being recorded when the period reaches it", async () => {
	await record(one, "a", at(9), 5);
	current = { from: at(14, 58), size: 1 };
	await saved.protect("a", at(9), at(9, 1));
	expect(cut).not.toHaveBeenCalled();
	cut.mockImplementationOnce(async () => void (await record(one, "a", at(14, 58), 2)));
	await saved.protect("a", at(14, 59), at(15));
	expect(cut).toHaveBeenCalledOnce();
});

it("does not chop the recording in pieces of a few seconds", async () => {
	current = { from: at(15) - 3000, size: 1 };
	await saved.cut("a");
	expect(cut).not.toHaveBeenCalled();
	current = { from: at(15) - MINUTE, size: 1 };
	await Promise.all([saved.cut("a"), saved.cut("a")]);
	expect(cut).toHaveBeenCalledOnce();
});

it("sends a file by parts, as a video element asks", async () => {
	const { file } = await record(one, "a", at(10), 5);
	const place = saved.find("a", file) ?? expect.fail();
	const server: Server = createServer((request, response) => void sendFile(request, response, request.url === "/nada" ? `${place}x` : place));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const ask = async (range?: string, url = "/", method = "GET") => {
		const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${url}`, { method, headers: range ? { Range: range } : {} });
		return { status: response.status, range: response.headers.get("content-range"), length: Number(response.headers.get("content-length")), body: Buffer.from(await response.arrayBuffer()) };
	};
	const whole = await ask();
	expect(whole.status).toBe(200);
	const size = whole.body.length;
	expect(size).toBeGreaterThan(1000);
	expect(await ask("bytes=10-19")).toEqual({ status: 206, range: `bytes 10-19/${size}`, length: 10, body: whole.body.subarray(10, 20) });
	expect((await ask("bytes=100-")).body).toEqual(whole.body.subarray(100));
	expect((await ask("bytes=-7")).body).toEqual(whole.body.subarray(size - 7));
	expect((await ask(`bytes=5-${size + 100}`)).range).toBe(`bytes 5-${size - 1}/${size}`);
	expect(await ask(`bytes=${size}-`)).toMatchObject({ status: 416, range: `bytes */${size}` });
	expect((await ask("bytes=9-3")).status).toBe(416);
	expect((await ask("linhas=1-2")).status).toBe(200);
	expect((await ask(undefined, "/", "HEAD")).length).toBe(size);
	expect((await ask(undefined, "/nada")).status).toBe(404);
	server.closeAllConnections();
	server.close();
});
