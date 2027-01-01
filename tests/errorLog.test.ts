import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Camera } from "@shared/camera.types";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createErrorLog } from "../src/main/log/errorLog";
import { privateValues } from "../src/main/log";
import { createSanitizer } from "../src/main/log/sanitize";

vi.mock("electron", () => ({ app: {}, shell: {} }));
vi.mock("../src/main/ipc/guard", () => ({ guarded: {} }));
vi.mock("../src/main/storage/applicationStore", () => ({ applicationStore: {} }));

const camera: Camera = {
	id: "portao-da-rua-1a2b3c",
	name: "Portão da Rua",
	sourceType: "rtsp",
	xaddrs: "http://camera-rua:8899/onvif",
	username: "vigia",
	password: "s&nha/f0rte",
	lowQualitySource: "rtsp://vigia:s%26nha%2Ff0rte@177.20.30.40:554/2",
	highQualitySource: "rtsp://outro:segunda-senha@dvr-casa/1",
	enabled: true,
	fitMode: "cover",
	createdAt: "",
	updatedAt: "",
};
const clean = createSanitizer(privateValues(camera));

it("keeps the cause and drops everything that identifies the camera", () => {
	const messages = [
		'WRN [rtsp] error="dial tcp 177.20.30.40:554: i/o timeout" stream=portao-da-rua-1a2b3c_low',
		"rtsp://vigia:s%26nha%2Ff0rte@177.20.30.40:554/2 wrong user/pass",
		"lookup camera-rua: no such host",
		"lookup dvr-casa: no such host",
		"login vigia s&nha/f0rte recusado",
		"PORTÃO DA RUA caiu, portao-da-rua_high",
		"segunda-senha de outro",
	].map(clean);
	const all = messages.join("\n");
	for (const secret of ["177.20", "portao", "portão", "vigia", "f0rte", "camera-rua", "dvr-casa", "segunda", "outro"])
		expect(all.toLowerCase()).not.toContain(secret);
	expect(messages[0]).toContain("i/o timeout");
	expect(messages[1]).toContain("wrong user/pass");
	expect(messages[2]).toContain("no such host");
});

it("keeps the place in go2rtc's code", () => {
	expect(clean("WRN github.com/AlexxIT/go2rtc/internal/streams/producer.go:255 > error=EOF url=rtsp://x/1")).toBe(
		"WRN producer.go:255 > error=EOF url=[endereço]",
	);
});

it("drops what looks private even when the app does not know it", () => {
	const text = createSanitizer([])(
		String.raw`C:\Users\fulano\AppData\x.json /home/fulano/.config/x fe80::1c2b:3d4e%eth0 aa:bb:cc:dd:ee:ff 10.0.0.7 nas.local password="abc def" token=xyz a@b.com.br 9f86d081884c7d659a2feaa0c55ad015`,
	);
	for (const secret of ["fulano", "fe80", "aa:bb", "10.0", "nas", "abc", "xyz", "a@b", "9f86"])
		expect(text).not.toContain(secret);
});

it("does not erase letters because of a camera with a short name", () => {
	expect(createSanitizer(["A", "", "  "])("A câmera A parou às 10:20:30")).toBe(
		"[oculto] câmera [oculto] parou às 10:20:30",
	);
});

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mlc-log-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
const create = (maxFile?: number) =>
	createErrorLog({
		folder: path.join(folder, "registro"),
		clean: () => clean,
		now: () => new Date(2026, 11, 27, 10, 20, 30),
		maxFile,
	});

it("writes only when asked, and counts repeated messages", () => {
	const log = create();
	for (let port = 0; port < 50; port++) log.add("go2rtc", `read tcp 10.0.0.1:${port}: EOF tentativa ${port}`);
	log.add("app", "outra\ncoisa");
	expect(readdirSync(folder)).toEqual([]);
	expect(log.lines()).toEqual([
		"2026-12-27 10:20:30 [go2rtc] read tcp [endereço]: EOF tentativa 0 (50 vezes)",
		"2026-12-27 10:20:30 [app] outra coisa",
	]);
});

it("cleans before it cuts a long message", () => {
	const log = create();
	log.add("app", `${"x ".repeat(245)}s&nha/f0rte`);
	expect(log.lines()[0]).not.toContain("s&n");
});

it("never takes more than two files", () => {
	const log = create(2000);
	for (let i = 0; i < 100; i++) {
		log.add("app", `${"palavra ".repeat(20)}`);
		log.flush();
	}
	expect(readdirSync(path.join(folder, "registro")).sort()).toEqual(["registro-anterior.log", "registro.log"]);
	expect(log.size()).toBeLessThan(2 * 2300);
	log.clear();
	expect(log.size()).toBe(0);
	expect(readdirSync(path.join(folder, "registro"))).toEqual([]);
});

it("limits a flood of different messages and says so", () => {
	const log = create();
	const word = (i: number) => String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26));
	for (let i = 0; i < 300; i++) log.add("app", `falha ${word(i)}`);
	const lines = log.lines();
	expect(lines).toHaveLength(201);
	expect(lines[200]).toContain("100 mensagens a mais");
	expect(readFileSync(path.join(folder, "registro", "registro.log"), "utf8")).toContain("falha aa");
});
