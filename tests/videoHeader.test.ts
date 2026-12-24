import { expect, it } from "vitest";
import { createHeaderRepair, videoSize } from "../src/main/remote/videoHeader";

// What go2rtc sends for a Wi-Fi camera whose SDP announces 320x180 Baseline and streams 640x360 Main.
const INIT = Buffer.from(
	"AAAAHGZ0eXBpc281AAACAGlzbzVpc282bXA0MQAAAnhtb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAAAABAAABAAAA" +
	"AAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/////" +
	"AAAB3HRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAA" +
	"AAEAAAAAAAAAAAAAAAAAAEAAAAABQAAAALQAAAAAAXhtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAAV+QAAAAAFXEAAAAAAAt" +
	"aGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAEjbWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAA" +
	"JGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAA43N0YmwAAACXc3RzZAAAAAAAAAABAAAAh2F2YzEAAAAAAAAA" +
	"AQAAAAAAAAAAAAAAAAAAAAABQAC0AEgAAABIAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY//8A" +
	"AAAhYXZjQwFCABT/4QAKZ0IAFJWoUGfnQAEABGjOPIAAAAAQcGFzcAAAAAEAAAABAAAAEHN0dHMAAAAAAAAAAAAAABBzdHNj" +
	"AAAAAAAAAAAAAAAUc3RzegAAAAAAAAAAAAAAAAAAABBzdGNvAAAAAAAAAAAAAAAobXZleAAAACB0cmV4AAAAAAAAAAEAAAAB" +
	"AAAAAAAAAAAAAAAA",
	"base64",
);
const SPS = Buffer.from("274de0288d680a02ff9610000003001000000301e0f1422a", "hex");
const PPS = Buffer.from("28ee02d248", "hex");
const ANNOUNCED = Buffer.from("6742001495a85067e740", "hex");
const CODEC = JSON.stringify({ type: "mse", value: "video/mp4; codecs=\"avc1.420029\"" });

const box = (type: string, ...parts: Buffer[]) => {
	const body = Buffer.concat(parts);
	const head = Buffer.alloc(8);
	head.writeUInt32BE(body.length + 8);
	head.write(type, 4, "latin1");
	return Buffer.concat([head, body]);
};
const unit = (data: Buffer) => {
	const size = Buffer.alloc(4);
	size.writeUInt32BE(data.length);
	return Buffer.concat([size, data]);
};
const fragment = (...units: Buffer[]) => Buffer.concat([box("moof", Buffer.alloc(16)), box("mdat", ...units.map(unit))]);
const IDR = Buffer.from([0x25, 1, 2, 3]);

/** Walks every box, failing if a size does not match its content. */
function boxes(data: Buffer, start = 0, end = data.length, found = new Map<string, Buffer>()) {
	const skip: Record<string, number> = { moov: 0, trak: 0, mdia: 0, minf: 0, stbl: 0, stsd: 8, avc1: 78 };
	let offset = start;
	while (offset < end) {
		const size = data.readUInt32BE(offset);
		const type = data.toString("latin1", offset + 4, offset + 8);
		expect(size, type).toBeGreaterThanOrEqual(8);
		expect(offset + size, type).toBeLessThanOrEqual(end);
		found.set(type, data.subarray(offset + 8, offset + size));
		if (type in skip) boxes(data, offset + 8 + skip[type], offset + size, found);
		offset += size;
	}
	return found;
}

it("lê o tamanho real da imagem", () => {
	expect(videoSize(ANNOUNCED)).toEqual({ width: 320, height: 180 });
	expect(videoSize(SPS)).toEqual({ width: 640, height: 360 });
});

it("troca o cabeçalho anunciado pelo que a câmera transmite de verdade", () => {
	const repair = createHeaderRepair();
	expect(repair(CODEC)).toEqual([]);
	expect(repair(INIT)).toEqual([]);
	const first = fragment(SPS, PPS, IDR);
	const [codec, init, frame] = repair(first) as [string, Buffer, Buffer];
	expect(JSON.parse(codec)).toEqual({ type: "mse", value: 'video/mp4; codecs="avc1.4de028"' });
	expect(frame).toBe(first);
	const found = boxes(init);
	const avcC = found.get("avcC") as Buffer;
	expect(avcC.includes(SPS)).toBe(true);
	expect(avcC.includes(PPS)).toBe(true);
	expect(avcC.includes(ANNOUNCED)).toBe(false);
	expect(avcC.subarray(1, 4)).toEqual(SPS.subarray(1, 4));
	const avc1 = found.get("avc1") as Buffer;
	expect([avc1.readUInt16BE(24), avc1.readUInt16BE(26)]).toEqual([640, 360]);
	const tkhd = found.get("tkhd") as Buffer;
	expect([tkhd.readUInt32BE(tkhd.length - 8) >> 16, tkhd.readUInt32BE(tkhd.length - 4) >> 16]).toEqual([640, 360]);
	const next = fragment(IDR);
	expect(repair(next)).toEqual([next]);
});

it("não altera uma câmera com o cabeçalho certo nem uma que não repete o cabeçalho", () => {
	for (const units of [[ANNOUNCED, PPS, IDR], [IDR]]) {
		const repair = createHeaderRepair();
		repair(CODEC);
		repair(INIT);
		const first = fragment(...units);
		expect(repair(first)).toEqual([CODEC, INIT, first]);
	}
});

it("mantém o áudio na lista de formatos", () => {
	const repair = createHeaderRepair();
	repair(JSON.stringify({ type: "mse", value: 'video/mp4; codecs="avc1.420029,mp4a.40.2"' }));
	repair(INIT);
	expect(JSON.parse(String(repair(fragment(SPS, PPS, IDR))[0])).value).toBe(
		'video/mp4; codecs="avc1.4de028,mp4a.40.2"',
	);
});

it("repassa sem mexer erros, MJPEG, H.265 e dados inesperados", () => {
	const error = '{"type":"error","value":"mse: x"}';
	expect(createHeaderRepair()(error)).toEqual([error]);
	const jpeg = Buffer.from([255, 216, 1, 2]);
	expect(createHeaderRepair()(jpeg)).toEqual([jpeg]);
	const hevc = '{"type":"mse","value":"video/mp4; codecs=\\"hvc1.1.6.L153.B0\\""}';
	expect(createHeaderRepair()(hevc)).toEqual([hevc]);
	const repair = createHeaderRepair();
	repair(CODEC);
	expect(repair(jpeg)).toEqual([]);
	const broken = Buffer.from([0, 0, 0, 200, 1, 1, 1, 1, 9]);
	expect(repair(broken)).toEqual([CODEC, jpeg, broken]);
	const late = createHeaderRepair();
	late(CODEC);
	expect(late(error)).toEqual([CODEC, error]);
});
