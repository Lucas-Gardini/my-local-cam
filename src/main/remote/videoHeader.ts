/**
 * Some cameras announce one H.264 format in the SDP and stream another. go2rtc builds the MP4
 * header from the announced one. Chromium recovers from the stream itself, but Safari trusts the
 * header, fails to decode and reconnects forever. This rebuilds the header from the first frame.
 */
type Message = string | Buffer;

const SPS = 7;
const PPS = 8;
/** Boxes that contain the header, with the bytes that come before their children. */
const PARENTS: Record<string, number> = {
	moov: 0,
	trak: 0,
	mdia: 0,
	minf: 0,
	stbl: 0,
	stsd: 8,
	avc1: 78,
};

function* readBoxes(data: Buffer) {
	for (let offset = 0; offset + 8 <= data.length; ) {
		const size = data.readUInt32BE(offset);
		if (size < 8 || offset + size > data.length) return;
		const type = data.toString("latin1", offset + 4, offset + 8);
		yield { type, body: data.subarray(offset + 8, offset + size) };
		offset += size;
	}
}
function writeBox(type: string, body: Buffer): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(body.length + 8);
	head.write(type, 4, "latin1");
	return Buffer.concat([head, body]);
}

/** SPS and PPS sent along with the first picture. */
function parameterSets(fragment: Buffer) {
	let sps: Buffer | undefined;
	let pps: Buffer | undefined;
	for (const { type, body } of readBoxes(fragment)) {
		if (type !== "mdat") continue;
		for (let offset = 0; offset + 4 < body.length; ) {
			const size = body.readUInt32BE(offset);
			const unit = body.subarray(offset + 4, offset + 4 + size);
			if ((unit[0] & 31) === SPS) sps ??= unit;
			else if ((unit[0] & 31) === PPS) pps ??= unit;
			else break;
			offset += 4 + size;
		}
	}
	return sps && pps && sps.length > 4 ? { sps, pps } : null;
}

/** Picture size from the sequence parameter set (ITU-T H.264, 7.3.2.1.1). */
export function videoSize(sps: Buffer): { width: number; height: number } | null {
	const bytes: number[] = [];
	for (let i = 1; i < sps.length; i++)
		if (!(i > 2 && sps[i] === 3 && !sps[i - 1] && !sps[i - 2])) bytes.push(sps[i]);
	let position = 24;
	const bit = () => {
		if (position >= bytes.length * 8) throw new Error("SPS incompleto");
		const value = (bytes[position >> 3] >> (7 - (position & 7))) & 1;
		position++;
		return value;
	};
	const bits = (count: number) => {
		let value = 0;
		for (let i = 0; i < count; i++) value = value * 2 + bit();
		return value;
	};
	const unsigned = () => {
		let zeros = 0;
		while (!bit()) if (++zeros > 31) throw new Error("SPS inválido");
		return 2 ** zeros - 1 + bits(zeros);
	};
	const signed = () => {
		const value = unsigned();
		return value % 2 ? (value + 1) / 2 : -value / 2;
	};
	try {
		unsigned();
		let chroma = 1;
		if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(bytes[0])) {
			chroma = unsigned();
			if (chroma === 3 && bit()) chroma = 0;
			unsigned();
			unsigned();
			bit();
			if (bit()) {
				for (let list = 0; list < (chroma === 3 ? 12 : 8); list++) {
					if (!bit()) continue;
					let next = 8;
					let last = 8;
					for (let i = 0; i < (list < 6 ? 16 : 64); i++) {
						if (next) next = (last + signed() + 256) % 256;
						last = next || last;
					}
				}
			}
		}
		unsigned();
		const order = unsigned();
		if (order === 0) unsigned();
		else if (order === 1) {
			bit();
			signed();
			signed();
			for (let count = unsigned(); count > 0; count--) signed();
		}
		unsigned();
		bit();
		const columns = unsigned() + 1;
		const rows = unsigned() + 1;
		const progressive = bit();
		if (!progressive) bit();
		bit();
		const [left, right, top, bottom] = bit()
			? [unsigned(), unsigned(), unsigned(), unsigned()]
			: [0, 0, 0, 0];
		const unitX = chroma === 1 || chroma === 2 ? 2 : 1;
		const unitY = (chroma === 1 ? 2 : 1) * (2 - progressive);
		return {
			width: columns * 16 - (left + right) * unitX,
			height: rows * 16 * (2 - progressive) - (top + bottom) * unitY,
		};
	} catch {
		return null;
	}
}

function rebuild(data: Buffer, sps: Buffer, pps: Buffer): Buffer {
	const size = videoSize(sps);
	const lengthOf = (unit: Buffer) => Buffer.from([unit.length >> 8, unit.length & 255]);
	const parts: Buffer[] = [];
	for (const { type, body } of readBoxes(data)) {
		let content = body;
		if (type in PARENTS) {
			const head = Buffer.from(body.subarray(0, PARENTS[type]));
			if (type === "avc1" && size) {
				head.writeUInt16BE(size.width, 24);
				head.writeUInt16BE(size.height, 26);
			}
			content = Buffer.concat([head, rebuild(body.subarray(PARENTS[type]), sps, pps)]);
		} else if (type === "avcC") {
			content = Buffer.concat([
				Buffer.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1]),
				lengthOf(sps),
				sps,
				Buffer.from([1]),
				lengthOf(pps),
				pps,
			]);
		}
		parts.push(writeBox(type, content));
	}
	return Buffer.concat(parts);
}

/** Only the video track has a picture size to correct. */
function resizeTrack(init: Buffer, size: { width: number; height: number }) {
	for (let at = init.indexOf("trak"); at >= 0; at = init.indexOf("trak", at + 4)) {
		const track = init.subarray(at - 4, at - 4 + init.readUInt32BE(at - 4));
		const tkhd = track.indexOf("tkhd");
		if (tkhd < 0 || track.indexOf("avcC") < 0) continue;
		const end = tkhd - 4 + track.readUInt32BE(tkhd - 4);
		track.writeUInt32BE(size.width * 65536, end - 8);
		track.writeUInt32BE(size.height * 65536, end - 4);
	}
}

/** Holds the format and the header until the first frame, then lets everything through. */
export function createHeaderRepair() {
	let held: Message[] | null = [];
	return (message: Message): Message[] => {
		if (!held) return [message];
		if (!held.length) {
			if (typeof message === "string" && message.startsWith('{"type":"mse"') && message.includes("avc1.")) {
				held.push(message);
				return [];
			}
			held = null;
			return [message];
		}
		if (held.length === 1 && typeof message !== "string") {
			held.push(message);
			return [];
		}
		const [codec, init] = held;
		const waiting = held;
		held = null;
		const sets = typeof message === "string" ? null : parameterSets(message);
		if (!sets || typeof codec !== "string" || typeof init === "string" || !init || init.includes(sets.sps))
			return [...waiting, message];
		const repaired = rebuild(init, sets.sps, sets.pps);
		const size = videoSize(sets.sps);
		if (size) resizeTrack(repaired, size);
		const format = `avc1.${sets.sps.toString("hex", 1, 4)}`;
		return [codec.replace(/avc1\.[0-9a-f]{6}/i, format), repaired, message];
	};
}
