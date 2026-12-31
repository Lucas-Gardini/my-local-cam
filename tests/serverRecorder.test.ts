import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type CameraRecorder, createCameraRecorder } from "../src/server/recording/cameraRecorder";
import { type Catalog, openCatalog } from "../src/server/recording/catalog";
import { createGate, gateKey } from "../src/server/recording/gate";
import { fragment, opening, read } from "./support/mp4";

let root: string;
let server: Server;
let answer: (response: ServerResponse, count: number) => void;
let asked = 0;
let catalogs: Record<string, Catalog>;
let disk: string | null;
let failures: string[];
let recorder: CameraRecorder;
const frame = (index: number, data = `quadro-${index};`) => fragment(1, 1800, data, index % 5 === 0);
/** 50 frames a second, one of each five complete. */
function live(response: ServerResponse, from = 0) {
	response.write(opening());
	let index = from;
	const timer = setInterval(() => response.write(frame(index++)), 20);
	response.on("close", () => clearInterval(timer));
}
beforeEach(async () => {
	root = mkdtempSync(path.join(tmpdir(), "mylocalcam-gravador-"));
	catalogs = { um: await openCatalog(mkdtempSync(path.join(root, "um-"))), dois: await openCatalog(mkdtempSync(path.join(root, "dois-"))) };
	disk = "um";
	failures = [];
	asked = 0;
	server = createServer((_, response) => answer(response, ++asked));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterEach(async () => {
	await recorder?.stop();
	server.closeAllConnections();
	server.close();
	rmSync(root, { recursive: true });
});
const start = (extra = {}, gate = createGate()) => {
	recorder = createCameraRecorder({
		camera: "portao",
		url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
		key: "dvr",
		gate,
		target: () => (disk ? { disk, catalog: catalogs[disk] } : null),
		diskFailed: (name) => {
			failures.push(name);
			disk = "dois";
		},
		log: () => {},
		length: 300,
		silence: 400,
		delays: [20, 40, 80],
		steady: 10_000,
		...extra,
	});
	return recorder;
};
const samples = (catalog: Catalog) =>
	catalog.list("portao").map((segment) => read(readFileSync(catalog.path(segment))).tracks[0].samples);

it("divides a stream in files without losing a frame", async () => {
	answer = (response) => live(response);
	start();
	await expect.poll(() => catalogs.um.list("portao").length, { timeout: 4000 }).toBeGreaterThanOrEqual(3);
	expect(recorder.state()).toMatchObject({ status: "recording", disk: "um", video: "avc1" });
	await recorder.stop();
	const files = samples(catalogs.um);
	for (const [first] of files) expect(Number(first.match(/\d+/)?.[0]) % 5).toBe(0);
	const all = files.flat();
	expect(all).toEqual(all.map((_, index) => `quadro-${index};`));
	expect(asked).toBe(1);
});

it("connects again when the video stops, waiting longer each time", async () => {
	const at: number[] = [];
	answer = (response) => {
		at.push(Date.now());
		response.writeHead(500).end("dial tcp: i/o timeout");
	};
	start();
	await expect.poll(() => at.length, { timeout: 4000 }).toBeGreaterThanOrEqual(5);
	const waits = at.slice(1).map((time, index) => time - at[index]);
	expect(waits[0]).toBeGreaterThanOrEqual(15);
	expect(waits[2]).toBeGreaterThanOrEqual(75);
	expect(waits[3]).toBeLessThan(400);
	expect(recorder.state()).toMatchObject({ status: "failed", reason: "timeout" });
	answer = (response, count) => (count % 2 ? live(response) : response.write(Buffer.concat([opening(), frame(0), frame(1)])));
	await expect.poll(() => catalogs.um.list("portao").length, { timeout: 4000 }).toBeGreaterThanOrEqual(2);
});

it("does not take sound alone as video", async () => {
	answer = (response) => {
		response.write(opening({ video: null, audio: "fLaC" }));
	};
	start();
	await expect.poll(() => recorder.state().reason).toBe("unsupported-codec");
	expect(readdirSync(root).flatMap((name) => readdirSync(path.join(root, name)))).toEqual([]);
});

it("tries a refused password once for all the cameras of the device", async () => {
	const gate = createGate();
	answer = (response) => response.writeHead(500).end("streams: wrong user/pass");
	const first = start({}, gate);
	const second = start({ camera: "garagem" }, gate);
	await expect.poll(() => [first.state().status, second.state().status]).toEqual(["refused", "refused"]);
	await new Promise((resolve) => setTimeout(resolve, 200));
	expect(asked).toBe(1);
	answer = (response) => live(response);
	gate.forget("dvr");
	first.wake();
	second.wake();
	await expect.poll(() => [first.state().status, second.state().status]).toEqual(["recording", "recording"]);
	await first.stop();
});

it("goes on in another disk when one fails", async () => {
	answer = (response) => live(response);
	let broken = false;
	const { open } = catalogs.um;
	catalogs.um.open = async (...args) => {
		const segment = await open(...args);
		const { write } = segment;
		segment.write = (parts) => (broken ? Promise.reject(new Error("EIO")) : write(parts));
		return segment;
	};
	start({ length: 60_000 });
	await expect.poll(() => recorder.state().status).toBe("recording");
	broken = true;
	await expect.poll(() => recorder.state().disk, { timeout: 3000 }).toBe("dois");
	expect(failures).toEqual(["um"]);
	await recorder.stop();
	expect(samples(catalogs.dois).flat().length).toBeGreaterThan(0);
	expect(asked).toBe(1);
});

it("opens no connection while there is no disk", async () => {
	disk = null;
	answer = (response) => live(response);
	start();
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(asked).toBe(0);
	expect(recorder.state().status).toBe("no-disk");
	disk = "um";
	recorder.wake();
	await expect.poll(() => recorder.state().status).toBe("recording");
});

it("closes the current file on request, to show what has just happened", async () => {
	answer = (response) => live(response);
	start({ length: 60_000 });
	await expect.poll(() => recorder.state().status).toBe("recording");
	await new Promise((resolve) => setTimeout(resolve, 150));
	await recorder.cut();
	expect(catalogs.um.list("portao")).toHaveLength(1);
	expect(recorder.state().status).toBe("recording");
});

it("knows the device by its address and password", () => {
	const key = gateKey("dvrip://admin:a@10.0.0.2:34567?channel=0&subtype=0");
	expect(gateKey("dvrip://admin:a@10.0.0.2:34567?channel=3&subtype=1")).toBe(key);
	expect(gateKey("dvrip://admin:b@10.0.0.2:34567?channel=0&subtype=0")).not.toBe(key);
	expect(key).not.toContain("admin");
});
