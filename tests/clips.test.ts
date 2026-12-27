import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { recordClip } from "../src/main/clips/recorder";

const u32 = (...values: number[]) => {
	const buffer = Buffer.alloc(values.length * 4);
	values.forEach((value, index) => buffer.writeUInt32BE(value, index * 4));
	return buffer;
};
const box = (type: string, ...parts: Uint8Array[]) => {
	const body = Buffer.concat(parts);
	return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]);
};
const track = (id: number, scale: number) =>
	box("trak", box("tkhd", u32(3, 0, 0, id, 0, 0), Buffer.alloc(60)),
		box("mdia", box("mdhd", u32(0, 0, 0, scale, 0, 0)), box("hdlr", Buffer.alloc(24)),
			box("minf", box("dinf"), box("stbl", box("stsd", Buffer.from(`formato${id}`)), box("stts", u32(0, 0)), box("stsc", u32(0, 0)), box("stsz", u32(0, 0, 0)), box("stco", u32(0, 0))))));
const start = Buffer.concat([
	box("ftyp", Buffer.from("isom")),
	box("moov", box("mvhd", u32(0, 0, 0, 1000, 0), Buffer.alloc(80)), track(1, 90_000), track(2, 8000), box("mvex", box("trex"))),
]);
function fragment(id: number, time: number, duration: number, data: string, key = true) {
	return Buffer.concat([
		box("moof", box("mfhd", u32(0, 1)), box("traf",
			box("tfhd", u32(0x20038, id, duration, data.length, key ? 0x2000000 : 0x1010000)),
			box("tfdt", u32(0x1000000, 0, time)),
			box("trun", u32(1, 1, 108)))),
		box("mdat", Buffer.from(data)),
	]);
}
const video = [
	fragment(1, 0, 9000, "quadro-1"),
	fragment(2, 0, 800, "som-1"),
	fragment(1, 9000, 9000, "quadro-dois", false),
	fragment(2, 800, 800, "som-dois"),
	fragment(1, 18_000, 18_000, "quadro-3"),
];

/** Reads the finished file the way a player does: only through the tables of the `moov`. */
function read(file: Buffer) {
	const boxes = (from: number, to: number) => {
		const found: { type: string; from: number; to: number }[] = [];
		for (let at = from; at < to; at += file.readUInt32BE(at))
			found.push({ type: file.toString("latin1", at + 4, at + 8), from: at + 8, to: at + file.readUInt32BE(at) });
		return found;
	};
	const top = boxes(0, file.length);
	const inside = (parent: { from: number; to: number }, ...names: string[]) =>
		names.reduce((at, name) => boxes(at.from, at.to).find(({ type }) => type === name) ?? expect.fail(name), parent);
	const moov = inside({ from: 0, to: file.length }, "moov");
	const list = (at: { from: number; to: number }, skip: number) =>
		Array.from({ length: (at.to - at.from - skip) / 4 }, (_, index) => file.readUInt32BE(at.from + skip + index * 4));
	return {
		top: top.map(({ type }) => type),
		movie: file.readUInt32BE(inside(moov, "mvhd").from + 16),
		inner: boxes(moov.from, moov.to).map(({ type }) => type),
		tracks: boxes(moov.from, moov.to).filter(({ type }) => type === "trak").map((trak) => {
			const table = inside(trak, "mdia", "minf", "stbl");
			const sizes = list(inside(table, "stsz"), 12);
			const names = boxes(table.from, table.to).map(({ type }) => type);
			return {
				format: file.toString("latin1", inside(table, "stsd").from, inside(table, "stsd").to),
				samples: list(inside(table, "stco"), 8).map((at, index) => file.toString("latin1", at, at + sizes[index])),
				times: list(inside(table, "stts"), 8),
				keys: names.includes("stss") ? list(inside(table, "stss"), 8) : null,
				duration: file.readUInt32BE(inside(trak, "mdia", "mdhd").from + 16),
			};
		}),
	};
}

let folder: string;
let server: Server;
let answer: (response: ServerResponse) => void;
let closed = 0;
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const at = new Date(2026, 11, 24, 21, 30, 5);
const options = () => ({ url: url(), folder, camera: "Garagem", date: at, limit: 5000, silence: 5000 });
beforeEach(async () => {
	folder = await mkdtemp(path.join(tmpdir(), "mylocalcam-trechos-"));
	closed = 0;
	server = createServer((_, response) => {
		response.on("close", () => closed++);
		answer(response);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterEach(async () => {
	server.closeAllConnections();
	server.close();
	await rm(folder, { recursive: true });
});
const saved = async () => read(await readFile(path.join(folder, "Garagem 2026-12-24 21-30-05.mp4")));

it("grava até a pessoa parar e entrega um MP4 comum, com o vídeo original", async () => {
	answer = (response) => {
		const all = Buffer.concat([start, ...video]);
		// Cut anywhere: the network does not respect the boxes.
		for (let from = 0; from < all.length; from += 37) response.write(all.subarray(from, from + 37));
	};
	const clip = recordClip(options());
	await clip.started;
	await new Promise((resolve) => setTimeout(resolve, 150));
	clip.stop();
	expect(await clip.done).toMatchObject({ reason: "stopped" });
	const file = await saved();
	expect(file.tracks).toEqual([
		{ format: "formato1", samples: ["quadro-1", "quadro-dois", "quadro-3"], times: [2, 9000, 1, 18_000], keys: [1, 3], duration: 36_000 },
		{ format: "formato2", samples: ["som-1", "som-dois"], times: [2, 800], keys: null, duration: 1600 },
	]);
	expect(file.movie).toBe(400);
	expect(file.inner).not.toContain("mvex");
	expect(file.top.filter((type) => type === "moov")).toHaveLength(1);
	expect(file.top).not.toContain("moof");
	await expect.poll(() => closed).toBe(1);
});

it("para sozinha no limite", async () => {
	answer = (response) => void response.write(Buffer.concat([start, ...video]));
	const clip = recordClip({ ...options(), limit: 200 });
	expect(await clip.done).toMatchObject({ reason: "limit" });
	expect((await saved()).tracks[0].samples).toHaveLength(3);
});

it("guarda o que já tinha quando a câmera cai no meio de um quadro", async () => {
	answer = (response) => {
		response.write(Buffer.concat([start, ...video.slice(0, 4), video[4].subarray(0, -3)]));
		setTimeout(() => response.destroy(), 50);
	};
	expect(await recordClip(options()).done).toMatchObject({ reason: "lost" });
	expect((await saved()).tracks[0].samples).toEqual(["quadro-1", "quadro-dois"]);
});

it("termina quando a câmera para de mandar vídeo", async () => {
	answer = (response) => void response.write(Buffer.concat([start, ...video]));
	expect(await recordClip({ ...options(), silence: 150 }).done).toMatchObject({ reason: "lost" });
	expect((await saved()).tracks[0].samples).toHaveLength(3);
});

it("não deixa arquivo vazio e nunca substitui outro", async () => {
	answer = (response) => void response.writeHead(500).end("sem vídeo");
	await expect(recordClip(options()).started).rejects.toThrow();
	answer = (response) => response.end(start);
	await expect(recordClip(options()).done).rejects.toThrow(/vídeo/);
	expect(await readdir(folder)).toEqual([]);

	await writeFile(path.join(folder, "Garagem 2026-12-24 21-30-05.mp4"), "outro");
	answer = (response) => response.end(Buffer.concat([start, ...video]));
	await recordClip(options()).done;
	expect((await readdir(folder)).sort()).toEqual(["Garagem 2026-12-24 21-30-05 (2).mp4", "Garagem 2026-12-24 21-30-05.mp4"]);
	expect(await readFile(path.join(folder, "Garagem 2026-12-24 21-30-05.mp4"), "utf8")).toBe("outro");
	await expect(recordClip({ ...options(), folder: path.join(folder, "sumiu") }).started).rejects.toThrow(/pasta/i);
});
