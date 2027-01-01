import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { GB } from "../src/server/recording/cleanup";
import { createDisks } from "../src/server/recording/disks";
import { createRecording, type RecordedCamera } from "../src/server/recording";
import { openRecordingSettings } from "../src/server/recording/settings";
import { fragment, opening } from "./support/mp4";

let base: string;
let server: Server;
let asked: string[];
let cameras: RecordedCamera[];
let mounted: string[];
let free: number;
let recording: ReturnType<typeof createRecording>;
let disks: ReturnType<typeof createDisks>;
let settings: ReturnType<typeof openRecordingSettings>;
const camera = (id: string, change = {}): RecordedCamera => ({ id, name: id.toUpperCase(), enabled: true, stream: `${id}_1`, source: `rtsp://u:s@${id}/1`, ...change });

beforeEach(async () => {
	base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "mylocalcam-gravacao-")));
	for (const name of ["um", "dois"]) mkdirSync(path.join(base, name));
	mounted = [path.join(base, "um"), path.join(base, "dois")];
	free = 400 * GB;
	asked = [];
	server = createServer((request, response) => {
		asked.push(request.url ?? "");
		response.write(opening());
		let index = 0;
		const timer = setInterval(() => response.write(fragment(1, 1800, `quadro-${index}`, index++ % 5 === 0)), 20);
		response.on("close", () => clearInterval(timer));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	settings = openRecordingSettings(path.join(base, "gravacao.json"));
	disks = createDisks({ read: settings.disks, write: settings.setDisks, mounts: async () => mounted, space: async () => ({ free, total: 500 * GB }), log: () => {}, changed: () => recording?.update(), returnAfter: 0 });
	cameras = [camera("a")];
	recording = createRecording({
		cameras: () => cameras,
		settings,
		disks,
		bridgeUrl: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		log: () => {},
		options: { length: 200, silence: 500, delays: [30] },
	});
	await disks.add(path.join(base, "um"), null);
	recording.update();
});
afterEach(async () => {
	await recording.stop();
	server.closeAllConnections();
	server.close();
	rmSync(base, { recursive: true, force: true });
});
const status = () => Object.fromEntries(recording.describe().map(({ id, status, disk }) => [id, `${status} ${disk}`]));

it("follows the list of cameras: new, paused, edited and removed", async () => {
	await expect.poll(status).toEqual({ a: "recording um" });
	cameras = [camera("a"), camera("b", { enabled: false })];
	recording.update();
	await expect.poll(status).toEqual({ a: "recording um", b: "paused null" });
	expect(asked).toHaveLength(1);
	expect(asked[0]).toBe("/api/stream.mp4?src=a_1&mp4=flac");
	cameras = [camera("a", { stream: "a_2" }), camera("b")];
	recording.update();
	await expect.poll(() => asked.length).toBe(3);
	expect(asked[1]).toContain("src=a_2");
	settings.setCamera("a", { sound: false });
	recording.update();
	await expect.poll(() => asked.length).toBe(4);
	expect(asked[3]).toBe("/api/stream.mp4?src=a_2&video=h264%2Ch265");
	cameras = [camera("b")];
	recording.update();
	await expect.poll(status).toEqual({ b: "recording um" });
	// What it recorded stays until the ordinary cleaning.
	expect(recording.segments("a").length).toBeGreaterThan(0);
});

it("moves to another disk when its own goes away, and back", async () => {
	await disks.add(path.join(base, "dois"), null);
	settings.setCamera("a", { disk: "um" });
	recording.update();
	await expect.poll(status).toEqual({ a: "recording um" });
	mounted = [path.join(base, "dois")];
	await disks.inspect();
	await expect.poll(status).toEqual({ a: "recording dois" });
	mounted = [path.join(base, "um"), path.join(base, "dois")];
	await disks.inspect();
	await expect.poll(status).toEqual({ a: "recording um" });
	expect(asked).toHaveLength(1);
	await expect.poll(() => recording.segments("a").length).toBeGreaterThan(1);
});

it("cleans the oldest, and never while there is room", async () => {
	await expect.poll(() => recording.segments("a").length, { timeout: 4000 }).toBeGreaterThanOrEqual(3);
	const [first] = recording.segments("a");
	await recording.clean();
	expect(recording.segments("a")).toContain(first);
	free = 25 * GB - 1;
	await recording.clean();
	expect(recording.segments("a")).not.toContain(first);
	expect(recording.segments("a").length).toBeGreaterThan(0);
	free = GB / 2;
	await recording.clean();
	await expect.poll(status).toEqual({ a: "no-disk null" });
	expect(recording.warnings()).toContainEqual({ kind: "disk-full", name: "um", stopped: true });
});

it("warns about what is not being recorded", async () => {
	await expect.poll(status).toEqual({ a: "recording um" });
	expect(recording.warnings()).toEqual([]);
	mounted = [];
	await disks.inspect();
	expect(recording.warnings()).toEqual([{ kind: "disk", name: "um" }]);
	await expect.poll(status).toEqual({ a: "no-disk null" });
	expect(recording.warnings(Date.now() + 3 * 60_000)).toContainEqual({ kind: "camera", name: "A", reason: "no-disk" });
});
