import { expect } from "vitest";

export const u32 = (...values: number[]) => {
	const buffer = Buffer.alloc(values.length * 4);
	values.forEach((value, index) => buffer.writeUInt32BE(value, index * 4));
	return buffer;
};
export const box = (type: string, ...parts: Uint8Array[]) => {
	const body = Buffer.concat(parts);
	return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]);
};

/** Reads the finished file the way a player does: only through the tables of the `moov`. */
export function read(file: Buffer) {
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

const track = (id: number, scale: number, kind: "vide" | "soun", codec: string) =>
	box("trak", box("tkhd", u32(3, 0, 0, id, 0, 0), Buffer.alloc(60)),
		box("mdia", box("mdhd", u32(0, 0, 0, scale, 0, 0)), box("hdlr", u32(0, 0), Buffer.from(kind), Buffer.alloc(12)),
			box("minf", box("dinf"), box("stbl", box("stsd", u32(0, 1), box(codec, Buffer.alloc(8))), box("stts", u32(0, 0)), box("stsc", u32(0, 0)), box("stsz", u32(0, 0, 0)), box("stco", u32(0, 0))))));
/** The start of a stream as go2rtc sends it. Video is the track 1, at 90 kHz. */
export const opening = ({ video = "avc1" as string | null, audio = null as string | null } = {}) => Buffer.concat([
	box("ftyp", Buffer.from("isom")),
	box("moov", box("mvhd", u32(0, 0, 0, 1000, 0), Buffer.alloc(80)),
		...(video ? [track(1, 90_000, "vide", video)] : []), ...(audio ? [track(2, 8000, "soun", audio)] : []), box("mvex", box("trex"))),
]);
export function fragment(id: number, duration: number, data: string | Buffer, key = true) {
	return Buffer.concat([
		box("moof", box("mfhd", u32(0, 1)), box("traf",
			box("tfhd", u32(0x20038, id, duration, data.length, key ? 0x2000000 : 0x1010000)),
			box("tfdt", u32(0x1000000, 0, 0)),
			box("trun", u32(1, 1, 108)))),
		box("mdat", Buffer.from(data as string)),
	]);
}
