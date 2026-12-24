// Run with electron scripts/generate-icon.cjs. Windows Vista+ supports PNG entries in ICO.
const { app, nativeImage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(__dirname, "../build");
try {
	const image = nativeImage.createFromPath(path.join(dir, "icon.png"));
	if (image.isEmpty()) throw new Error("Missing build/icon.png");
	const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
	const header = Buffer.alloc(6 + sizes.length * 16);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(sizes.length, 4);
	let offset = header.length;
	const entries = sizes.map((size, index) => {
		const data = image.resize({ width: size, height: size, quality: "best" }).toPNG();
		const pos = 6 + index * 16;
		header[pos] = header[pos + 1] = size % 256;
		header.writeUInt16LE(1, pos + 4);
		header.writeUInt16LE(32, pos + 6);
		header.writeUInt32LE(data.length, pos + 8);
		header.writeUInt32LE(offset, pos + 12);
		offset += data.length;
		return data;
	});
	fs.writeFileSync(path.join(dir, "icon.ico"), Buffer.concat([header, ...entries]));
	// Logo shown inside the app: 4x the sidebar size, so it stays sharp on scaled displays.
	fs.writeFileSync(
		path.resolve(__dirname, "../src/renderer/src/assets/logo.png"),
		image.resize({ width: 192, height: 192, quality: "best" }).toPNG(),
	);
	app.exit(0);
} catch (error) {
	console.error(error);
	app.exit(1);
}
