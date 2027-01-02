import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FragmentReader } from "../src/server/recording/fragments";
import { describeFile, openSegment, recoverSegment, startOf } from "../src/server/recording/segmentFile";
import { fragment, opening, read } from "./support/mp4";

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-arquivos-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

const pieces = [
	fragment(1, 9000, "completo-1"),
	fragment(2, 800, "som-1"),
	fragment(1, 9000, "parcial-1", false),
	fragment(1, 9000, "completo-2"),
	fragment(2, 800, "som-2"),
];
const stream = Buffer.concat([opening({ audio: "fLaC" }), ...pieces]);

it("finds the same frames wherever the network cuts the stream", () => {
	for (const size of [1, 7, 64, stream.length]) {
		const reader = new FragmentReader();
		const found = [];
		for (let at = 0; at < stream.length; at += size) found.push(...reader.feed(stream.subarray(at, at + size)));
		expect(found.map(({ video, key }) => [video, key])).toEqual([[true, true], [false, true], [true, false], [true, true], [false, true]]);
		expect(Buffer.concat(found.map(({ data }) => data)).equals(Buffer.concat(pieces))).toBe(true);
		expect(reader.init).toMatchObject({ video: "avc1", audio: "fLaC" });
	}
});

it("refuses what is not MP4", () => {
	expect(() => new FragmentReader().feed(Buffer.from("isto não é um vídeo, é um texto"))).toThrow();
});

const start = Date.UTC(2026, 11, 31, 22, 15, 3, 123);
async function record(parts: Buffer[], at = start) {
	const reader = new FragmentReader();
	const fragments = [...reader.feed(opening({ audio: "fLaC" })), ...reader.feed(Buffer.concat(parts))];
	if (!reader.init) throw new Error();
	const segment = await openSegment(folder, at, reader.init);
	await segment.write(fragments);
	return segment;
}

it("closes an ordinary MP4 with every frame, named by its start", async () => {
	const done = await (await record(pieces)).finish();
	expect(done).toMatchObject({ from: start, to: start + 300, video: "avc1", audio: "fLaC" });
	expect(readdirSync(folder)).toEqual(["20261231T221503123Z.mp4"]);
	expect(startOf("20261231T221503123Z.mp4")).toBe(start);
	const file = readFileSync(path.join(folder, done?.file ?? ""));
	expect(done?.size).toBe(file.length);
	const { top, tracks } = read(file);
	expect(top).toEqual(["ftyp", "mdat", "moov"]);
	expect(tracks[0]).toMatchObject({ samples: ["completo-1", "parcial-1", "completo-2"], keys: [1, 3] });
	expect(tracks[1].samples).toEqual(["som-1", "som-2"]);
	expect(await describeFile(path.join(folder, done?.file ?? ""))).toEqual({ seconds: 0.3, video: "avc1", audio: "fLaC" });
});

// Hundreds of files, one after the other: a slow disk needs more than the usual time.
it("keeps every whole frame of a file cut at any byte by a power failure", async () => {
	const segment = await record(pieces);
	await segment.abandon();
	const [name] = readdirSync(folder);
	expect(name).toBe("20261231T221503123Z.gravando.mp4");
	const whole = readFileSync(path.join(folder, name));
	const ends: number[] = [];
	let at = opening({ audio: "fLaC" }).length;
	for (const piece of pieces) ends.push((at += piece.length));
	for (let cut = 0; cut <= whole.length; cut += 5) {
		rmSync(folder, { recursive: true });
		mkdirSync(folder);
		writeFileSync(path.join(folder, name), whole.subarray(0, cut));
		const saved = await recoverSegment(path.join(folder, name));
		const frames = ends.filter((end) => end <= cut).length;
		if (!frames) {
			expect(saved).toBeNull();
			expect(readdirSync(folder)).toEqual([]);
			continue;
		}
		expect(readdirSync(folder)).toEqual(["20261231T221503123Z.mp4"]);
		const { tracks } = read(readFileSync(path.join(folder, "20261231T221503123Z.mp4")));
		expect(tracks.flatMap(({ samples }) => samples)).toHaveLength(frames);
	}
}, 20_000);

it("ignores the garbage a power failure leaves at the end, and finishes what was interrupted while closing", async () => {
	const segment = await record(pieces);
	await segment.abandon();
	const file = path.join(folder, "20261231T221503123Z.gravando.mp4");
	const whole = readFileSync(file);
	const closed = readFileSync(path.join(folder, (await (await record(pieces, start + 1000)).finish())?.file ?? ""));
	for (const tail of [Buffer.alloc(400), closed.subarray(whole.length)]) {
		writeFileSync(file, Buffer.concat([whole, tail]));
		expect((await recoverSegment(file))?.to).toBe(start + 300);
		expect(readFileSync(path.join(folder, "20261231T221503123Z.mp4")).equals(closed)).toBe(true);
		rmSync(path.join(folder, "20261231T221503123Z.mp4"));
	}
	writeFileSync(file, closed);
	expect(await recoverSegment(file)).toMatchObject({ from: start, to: start + 300, file: "20261231T221503123Z.mp4" });
});

it("never replaces a file when the clock goes back", async () => {
	const first = await (await record(pieces)).finish();
	const second = await (await record(pieces.slice(0, 1))).finish();
	expect(second?.file).not.toBe(first?.file);
	expect(startOf(second?.file ?? "")).toBe(start);
	expect(readdirSync(folder)).toHaveLength(2);
});

it("leaves nothing when no frame arrived", async () => {
	expect(await (await record([])).finish()).toBeNull();
	expect(readdirSync(folder)).toEqual([]);
});

// Safari and the players of Apple refuse `hev1`, the tag go2rtc writes.
const hevc = Buffer.concat([opening({ video: "hev1", audio: "fLaC" }), ...pieces]);
const onlyFile = () => {
	const [name] = readdirSync(folder);
	return { name, data: readFileSync(path.join(folder, name)) };
};

it("records H.265 with the tag that Apple opens, in the whole file and in the catalog", async () => {
	const reader = new FragmentReader();
	const fragments = reader.feed(hevc);
	if (!reader.init) throw new Error();
	expect(reader.init.video).toBe("hvc1");
	const segment = await openSegment(folder, start, reader.init);
	await segment.write(fragments);
	expect(await segment.finish()).toMatchObject({ video: "hvc1", audio: "fLaC" });
	const { name, data } = onlyFile();
	expect(data.includes("hev1")).toBe(false);
	expect(read(data).tracks[0].samples).toEqual(["completo-1", "parcial-1", "completo-2"]);
	expect(await describeFile(path.join(folder, name))).toMatchObject({ video: "hvc1", audio: "fLaC" });
});

it("recovers with the same tag a file that an older version left open", async () => {
	writeFileSync(path.join(folder, "20261231T221503123Z.gravando.mp4"), hevc);
	expect(await recoverSegment(path.join(folder, "20261231T221503123Z.gravando.mp4"))).toMatchObject({ video: "hvc1", audio: "fLaC" });
	const { name, data } = onlyFile();
	expect(name).toBe("20261231T221503123Z.mp4");
	expect(read(data).tracks[0].format).toContain("hvc1");
	expect(read(data).tracks[0].samples).toEqual(["completo-1", "parcial-1", "completo-2"]);
});
