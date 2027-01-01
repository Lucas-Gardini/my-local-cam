import { t } from "@shared/i18n";
/**
 * go2rtc sends MP4 in fragments, one per frame. That plays while it grows and survives a crash,
 * but many players show no duration and cannot seek. When the clip ends, `finish` describes the
 * same bytes with one ordinary index at the end of the file. The video itself is never touched.
 */
export interface Sample {
	offset: number;
	size: number;
	duration: number;
	shift: number;
	key: boolean;
}
interface Box {
	type: string;
	/** Of the whole box, header included. */
	from: number;
	body: number;
	to: number;
}

const HEADER = 8;
/** Far above any `moov` or `moof`, which hold no video. */
const MAX_INDEX = 1024 * 1024;

function boxes(data: Buffer, from: number, to: number): Box[] {
	const found: Box[] = [];
	for (let at = from; at + HEADER <= to; ) {
		const size = data.readUInt32BE(at);
		if (size < HEADER || at + size > to) throw new Error(t("MP4 inválido."));
		found.push({ type: data.toString("latin1", at + 4, at + 8), from: at, body: at + HEADER, to: at + size });
		at += size;
	}
	return found;
}
const child = (data: Buffer, parent: Box, type: string) =>
	boxes(data, parent.body, parent.to).find((box) => box.type === type);

function make(type: string, ...parts: Uint8Array[]): Buffer {
	const head = Buffer.alloc(HEADER, type, "latin1");
	head.write(type, 4, "latin1");
	head.writeUInt32BE(
		parts.reduce((total, part) => total + part.length, HEADER),
		0,
	);
	return Buffer.concat([head, ...parts]);
}
function numbers(values: number[]): Buffer {
	const data = Buffer.alloc(values.length * 4);
	values.forEach((value, index) => data.writeUInt32BE(value >>> 0, index * 4));
	return data;
}
/** Full box: version and flags, the count, and the entries. */
const table = (type: string, values: number[], width = 1) => make(type, numbers([0, values.length / width, ...values]));

/** What each track brings in a `moof` that starts at `at`. */
export function readFragment(moof: Buffer, from: number): [number, Sample[]][] {
	const found: [number, Sample[]][] = [];
	const [root] = boxes(moof, 0, moof.length);
	for (const traf of boxes(moof, root.body, root.to)) {
		if (traf.type !== "traf") continue;
		const tfhd = child(moof, traf, "tfhd");
		if (!tfhd) continue;
		const options = moof.readUInt32BE(tfhd.body);
		const id = moof.readUInt32BE(tfhd.body + 4);
		let at = tfhd.body + 8;
		const optional = (flag: number) => {
			if (!(options & flag)) return 0;
			at += 4;
			return moof.readUInt32BE(at - 4);
		};
		if (options & 1) at += 8;
		optional(2);
		const duration = optional(8);
		const size = optional(0x10);
		const flags = optional(0x20);
		const samples: Sample[] = [];
		let offset = 0;
		for (const trun of boxes(moof, traf.body, traf.to)) {
			if (trun.type !== "trun") continue;
			const has = moof.readUInt32BE(trun.body);
			const count = moof.readUInt32BE(trun.body + 4);
			let place = trun.body + 8;
			const next = () => {
				place += 4;
				return moof.readUInt32BE(place - 4);
			};
			if (has & 1) offset = from + next();
			const first = has & 4 ? next() : null;
			for (let index = 0; index < count; index++) {
				const sample = { offset, duration: has & 0x100 ? next() : duration, size: has & 0x200 ? next() : size };
				const own = has & 0x400 ? next() : index === 0 && first !== null ? first : flags;
				samples.push({ ...sample, key: !(own & 0x10000), shift: has & 0x800 ? next() : 0 });
				offset += sample.size;
			}
		}
		found.push([id, samples]);
	}
	return found;
}

export interface TrackInfo {
	id: number;
	video: boolean;
	/** The four letters of the format, as `avc1`. */
	codec: string;
}
/** Where the format of each track is, from the outside in. The entry comes after the version and the count. */
export const TO_FORMAT = ["moov", "trak", "mdia", "minf", "stbl", "stsd"];
export const FORMAT_TAG = HEADER + 8 + 4;
/**
 * go2rtc marks H.265 as `hev1`, which Safari and every player of Apple refuse. The header already has
 * the parameter sets that `hvc1` asks for, so only these four letters change, in the same place.
 */
export const OLD_TAG = "hev1";
export const APPLE_TAG = "hvc1";
export function useAppleTag(moov: Buffer): Buffer {
	const visit = (from: number, to: number, depth: number) => {
		for (const box of boxes(moov, from, to)) {
			if (box.type !== TO_FORMAT[depth]) continue;
			if (depth < TO_FORMAT.length - 1) visit(box.body, box.to, depth + 1);
			else if (moov.toString("latin1", box.from + FORMAT_TAG, box.from + FORMAT_TAG + 4) === OLD_TAG)
				moov.write(APPLE_TAG, box.from + FORMAT_TAG, "latin1");
		}
	};
	visit(0, moov.length, 0);
	return moov;
}
export function readTracks(moov: Buffer): TrackInfo[] {
	const [root] = boxes(moov, 0, moov.length);
	return boxes(moov, root.body, root.to).flatMap((trak) => {
		if (trak.type !== "trak") return [];
		const tkhd = child(moov, trak, "tkhd");
		const mdia = child(moov, trak, "mdia");
		const hdlr = mdia && child(moov, mdia, "hdlr");
		const minf = mdia && child(moov, mdia, "minf");
		const stbl = minf && child(moov, minf, "stbl");
		const stsd = stbl && child(moov, stbl, "stsd");
		if (!tkhd || !hdlr || !stsd) return [];
		return [{
			id: moov.readUInt32BE(tkhd.body + 12),
			video: moov.toString("latin1", hdlr.body + 8, hdlr.body + 12) === "vide",
			codec: moov.toString("latin1", stsd.body + 12, stsd.body + 16),
		}];
	});
}
export function readDuration(moov: Buffer): number {
	const [root] = boxes(moov, 0, moov.length);
	const mvhd = child(moov, root, "mvhd");
	if (!mvhd) throw new Error(t("MP4 inválido."));
	return moov.readUInt32BE(mvhd.body + 16) / moov.readUInt32BE(mvhd.body + 12);
}

export class Mp4Index {
	/** How far the file has been read, and up to where every frame is whole. */
	private end = 0;
	private whole = 0;
	private rest: Buffer = Buffer.alloc(0);
	/** Left of the video data of the current fragment. */
	private skip = 0;
	private moov: Buffer | null = null;
	private moovAt = 0;
	private readonly fragments: number[] = [];
	private readonly tracks = new Map<number, Sample[]>();
	private pending: [number, Sample[]][] = [];

	get samples(): number {
		return Math.max(0, ...[...this.tracks.values()].map((samples) => samples.length));
	}

	feed(chunk: Buffer): void {
		let data = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
		for (;;) {
			if (this.skip) {
				const passed = Math.min(this.skip, data.length);
				this.skip -= passed;
				this.end += passed;
				data = data.subarray(passed);
				if (this.skip) break;
				this.commit();
			}
			if (data.length < HEADER) break;
			const size = data.readUInt32BE(0);
			const type = data.toString("latin1", 4, 8);
			if (size < HEADER) throw new Error(t("MP4 inválido."));
			if (type === "mdat") {
				this.skip = size;
				continue;
			}
			if (size > MAX_INDEX) throw new Error(t("MP4 inválido."));
			if (data.length < size) break;
			const box = data.subarray(0, size);
			if (type === "moov") {
				this.moov = useAppleTag(Buffer.from(box));
				this.moovAt = this.end;
			} else if (type === "moof") {
				this.fragments.push(this.end);
				this.pending.push(...readFragment(box, this.end));
			}
			this.end += size;
			data = data.subarray(size);
		}
		this.rest = Buffer.from(data);
	}

	/** Samples count only after their whole data has arrived. */
	private commit() {
		this.whole = this.end;
		for (const [id, samples] of this.pending) {
			const known = this.tracks.get(id);
			if (known) known.push(...samples);
			else this.tracks.set(id, samples);
		}
		this.pending = [];
	}

	/** What to write, in order. Cutting it short at any point leaves a file that still plays. */
	finish(): { length: number; index: Buffer; hide: number[]; seconds: number } {
		const { moov } = this;
		if (!moov || !this.samples) throw new Error(t("A câmera não enviou vídeo."));
		const [root] = boxes(moov, 0, moov.length);
		const mvhd = child(moov, root, "mvhd");
		if (!mvhd) throw new Error(t("MP4 inválido."));
		// go2rtc writes both headers in version 0, with 32-bit times.
		const scale = moov.readUInt32BE(mvhd.body + 12);
		let longest = 0;
		const tracks: Buffer[] = [];
		for (const trak of boxes(moov, root.body, root.to)) {
			if (trak.type !== "trak") continue;
			const tkhd = child(moov, trak, "tkhd");
			const mdia = child(moov, trak, "mdia");
			const mdhd = mdia && child(moov, mdia, "mdhd");
			const samples = tkhd && this.tracks.get(moov.readUInt32BE(tkhd.body + 12));
			if (!samples?.length || !tkhd || !mdia || !mdhd) continue;
			const own = samples.reduce((total, { duration }) => total + duration, 0);
			const length = Math.round((own / moov.readUInt32BE(mdhd.body + 12)) * scale);
			longest = Math.max(longest, length);
			moov.writeUInt32BE(own, mdhd.body + 16);
			moov.writeUInt32BE(length, tkhd.body + 20);
			const rebuild = (box: Box): Buffer => {
				if (box.type === "stbl") return this.describe(moov, box, samples);
				if (!["trak", "mdia", "minf"].includes(box.type)) return moov.subarray(box.from, box.to);
				return make(box.type, ...boxes(moov, box.body, box.to).map(rebuild));
			};
			tracks.push(rebuild(trak));
		}
		moov.writeUInt32BE(longest, mvhd.body + 16);
		return {
			length: this.whole,
			index: make("moov", moov.subarray(mvhd.from, mvhd.to), ...tracks),
			hide: [this.moovAt, ...this.fragments.filter((place) => place < this.whole)],
			seconds: longest / scale,
		};
	}

	private describe(moov: Buffer, stbl: Box, samples: Sample[]): Buffer {
		const format = child(moov, stbl, "stsd");
		if (!format) throw new Error(t("MP4 inválido."));
		const runs = (values: number[]) => {
			const pairs: number[] = [];
			for (const value of values) {
				if (pairs.length && pairs[pairs.length - 1] === value) pairs[pairs.length - 2]++;
				else pairs.push(1, value);
			}
			return pairs;
		};
		const keys = samples.flatMap(({ key }, index) => (key ? [index + 1] : []));
		return make(
			"stbl",
			moov.subarray(format.from, format.to),
			table("stts", runs(samples.map(({ duration }) => duration)), 2),
			...(samples.some(({ shift }) => shift) ? [table("ctts", runs(samples.map(({ shift }) => shift)), 2)] : []),
			...(keys.length < samples.length ? [table("stss", keys)] : []),
			table("stsc", [1, 1, 1], 3),
			make("stsz", numbers([0, 0, samples.length, ...samples.map(({ size }) => size)])),
			table("stco", samples.map(({ offset }) => offset)),
		);
	}
}
