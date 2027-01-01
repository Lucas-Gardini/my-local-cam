import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { sendFile } from "../src/main/remote/sendFile";
import { box, opening } from "./support/mp4";

let folder: string;
let file: string;
let server: Server;
beforeEach(async () => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-envio-"));
	file = path.join(folder, "a.mp4");
	server = createServer((request, response) => void sendFile(request, response, file));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterEach(() => {
	server.closeAllConnections();
	server.close();
	rmSync(folder, { recursive: true });
});
const ask = async (range?: string) => {
	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { headers: range ? { Range: range } : {} });
	return Buffer.from(await response.arrayBuffer());
};
/** As the server leaves it: the first header hidden in the video data, and the index at the end. */
function finished(video: string, data = "quadro hev1 quadro") {
	const start = opening({ video, audio: "fLaC" });
	const ftyp = start.subarray(0, start.readUInt32BE(0));
	const moov = start.subarray(ftyp.length);
	return Buffer.concat([ftyp, box("mdat", moov, Buffer.from(data)), moov]);
}

it("sends an old H.265 file with the tag that Apple opens, and leaves the file as it is", async () => {
	const old = finished("hev1");
	writeFileSync(file, old);
	const tag = old.lastIndexOf("hev1");
	const expected = Buffer.from(old);
	expected.write("hvc1", tag, "latin1");
	expect((await ask()).equals(expected)).toBe(true);
	// A part may begin or end at any byte of the tag.
	for (let from = tag - 2; from <= tag + 5; from++)
		for (let to = from; to <= tag + 6; to++)
			expect((await ask(`bytes=${from}-${to}`)).toString("latin1")).toBe(expected.toString("latin1", from, to + 1));
	expect(readFileSync(file).equals(old)).toBe(true);
});

it("finds the tag after more video than one read brings", async () => {
	const old = finished("hev1", "x".repeat(600 * 1024));
	writeFileSync(file, old);
	const sent = await ask();
	expect(sent.length).toBe(old.length);
	expect(sent.toString("latin1", old.lastIndexOf("hev1")).slice(0, 4)).toBe("hvc1");
});

it("does not touch what is not an old H.265 file", async () => {
	for (const data of [finished("avc1"), finished("hvc1"), Buffer.from("hev1"), Buffer.alloc(64), finished("hev1").subarray(0, -40), Buffer.concat([box("ftyp"), Buffer.from("isto hev1 não é um vídeo")])]) {
		writeFileSync(file, data);
		expect((await ask()).equals(data)).toBe(true);
	}
});
