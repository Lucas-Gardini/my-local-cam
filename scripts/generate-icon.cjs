// One-off placeholder icon generator — run with `node scripts/generate-icon.cjs`.
// Produces build/icon.ico: a flat dark square with a lighter camera-lens dot,
// just enough for electron-builder's NSIS target to have a valid icon.
// Replace with real branded artwork before a real release.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const SIZE = 256;
const BG = [9, 9, 11, 255]; // zinc-950
const RING = [161, 161, 170, 255]; // zinc-400
const CENTER = [24, 24, 27, 255]; // zinc-900

function pixelAt(x, y) {
	const cx = SIZE / 2;
	const cy = SIZE / 2;
	const dx = x - cx;
	const dy = y - cy;
	const dist = Math.sqrt(dx * dx + dy * dy);
	const outerR = SIZE * 0.34;
	const ringWidth = SIZE * 0.06;
	const innerR = SIZE * 0.16;

	if (dist <= innerR) return CENTER;
	if (dist <= outerR && dist >= outerR - ringWidth) return RING;
	if (dist < outerR - ringWidth) return CENTER;
	return BG;
}

function buildRgbaBuffer() {
	const buffer = Buffer.alloc(SIZE * SIZE * 4);
	let offset = 0;
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			const [r, g, b, a] = pixelAt(x, y);
			buffer[offset++] = r;
			buffer[offset++] = g;
			buffer[offset++] = b;
			buffer[offset++] = a;
		}
	}
	return buffer;
}

function chunk(type, data) {
	const typeBuf = Buffer.from(type, "ascii");
	const lenBuf = Buffer.alloc(4);
	lenBuf.writeUInt32BE(data.length, 0);
	const crcInput = Buffer.concat([typeBuf, data]);
	const crcBuf = Buffer.alloc(4);
	crcBuf.writeUInt32BE(zlib.crc32(crcInput) >>> 0, 0);
	return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function buildPng() {
	const rgba = buildRgbaBuffer();
	const stride = SIZE * 4;
	const raw = Buffer.alloc((stride + 1) * SIZE);
	for (let y = 0; y < SIZE; y++) {
		raw[y * (stride + 1)] = 0; // filter: none
		rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
	}

	const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(SIZE, 0);
	ihdr.writeUInt32BE(SIZE, 4);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 6; // color type RGBA
	ihdr[10] = 0;
	ihdr[11] = 0;
	ihdr[12] = 0;

	const idat = zlib.deflateSync(raw);

	return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

function buildIco(pngBuffer) {
	const header = Buffer.alloc(6);
	header.writeUInt16LE(0, 0); // reserved
	header.writeUInt16LE(1, 2); // type: icon
	header.writeUInt16LE(1, 4); // 1 image

	const entry = Buffer.alloc(16);
	entry[0] = 0; // width 0 = 256
	entry[1] = 0; // height 0 = 256
	entry[2] = 0; // palette
	entry[3] = 0; // reserved
	entry.writeUInt16LE(1, 4); // color planes
	entry.writeUInt16LE(32, 6); // bits per pixel
	entry.writeUInt32LE(pngBuffer.length, 8); // image size
	entry.writeUInt32LE(header.length + entry.length, 12); // offset

	return Buffer.concat([header, entry, pngBuffer]);
}

const png = buildPng();
const ico = buildIco(png);
const outPath = path.join(__dirname, "..", "build", "icon.ico");
fs.writeFileSync(outPath, ico);
console.log(`Wrote ${outPath} (${ico.length} bytes)`);
