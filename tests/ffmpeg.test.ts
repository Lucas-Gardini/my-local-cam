import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { relative, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	FFMPEG_MISSING_MESSAGE,
	findFfmpeg,
	getUsbCaptureStatus,
	resolveRuntimeSource,
} from "../src/main/cameras/ffmpeg";

const temps: string[] = [];
function makeTempDir() {
	const dir = mkdtempSync(join(tmpdir(), "mlc-ffmpeg-test-"));
	temps.push(dir);
	return dir;
}

afterEach(() => {
	while (temps.length) {
		rmSync(temps.pop() as string, { recursive: true, force: true });
	}
});

describe("findFfmpeg", () => {
	it("finds ffmpeg.exe in PATH on Windows", () => {
		const dir = makeTempDir();
		const bin = join(dir, "ffmpeg.exe");
		writeFileSync(bin, "");
		expect(findFfmpeg(`;${dir};`, "win32")).toBe(bin);
	});

	it("returns null when missing or directory has the same name", () => {
		const dir = makeTempDir();
		mkdirSync(join(dir, "ffmpeg.exe"));
		expect(findFfmpeg(dir, "win32")).toBeNull();
		expect(findFfmpeg("", "win32")).toBeNull();
	});

	it("finds executable ffmpeg on Linux", () => {
		const dir = mkdtempSync(join(process.cwd(), ".tmp-ffmpeg-test-"));
		temps.push(dir);
		const bin = join(dir, "ffmpeg");
		writeFileSync(bin, "#!/bin/sh\n");
		chmodSync(bin, 0o755);
		const relDir = relative(process.cwd(), dir);
		expect(findFfmpeg(`:${relDir}:`, "linux")).toBe(join(relDir, "ffmpeg"));
	});
});

describe("resolveRuntimeSource", () => {
	it("leaves non-USB URLs unchanged", () => {
		expect(resolveRuntimeSource("rtsp://192.168.1.1/s", "missing")).toBe("rtsp://192.168.1.1/s");
		expect(resolveRuntimeSource("http://192.168.1.1/mjpeg", "ffmpeg")).toBe("http://192.168.1.1/mjpeg");
		expect(resolveRuntimeSource("tapo://p@192.168.1.1?subtype=0", "v4l2")).toBe(
			"tapo://p@192.168.1.1?subtype=0",
		);
	});

	it("translates valid usb:// sources according to runtime mode", () => {
		expect(resolveRuntimeSource("usb://0", "v4l2")).toBe("v4l2:device?video=/dev/video0&input_format=mjpeg");
		expect(resolveRuntimeSource("usb://2", "ffmpeg", [], "win32")).toBe("ffmpeg:device?video=2#video=h264");
		expect(resolveRuntimeSource("usb://2", "ffmpeg", [], "linux")).toBe("ffmpeg:device?video=/dev/video2#video=h264");
		const native = "v4l2:device?video=/dev/video2&input_format=h264&video_size=640x480&framerate=30";
		expect(resolveRuntimeSource("usb://2", "v4l2", [native + "#extra", native])).toBe(native);
		expect(resolveRuntimeSource("usb://0", "missing")).toBeNull();
	});

	it("rejects malformed usb:// addresses", () => {
		expect(() => resolveRuntimeSource("usb://0#flag", "ffmpeg")).toThrow();
	});
});

describe("getUsbCaptureStatus", () => {
	it("uses native v4l2 on Linux when advertised", async () => {
		expect(await getUsbCaptureStatus({ platform: "linux", hasV4l2: true, envPath: "" })).toEqual({
			available: true,
			mode: "v4l2",
		});
	});

	it("falls back to ffmpeg or missing on Linux when v4l2 is absent", async () => {
		expect(await getUsbCaptureStatus({ platform: "linux", hasV4l2: false, envPath: "" })).toEqual({
			available: false,
			mode: "missing",
			message: FFMPEG_MISSING_MESSAGE,
		});
		const dir = mkdtempSync(join(process.cwd(), ".tmp-ffmpeg-test-"));
		temps.push(dir);
		const bin = join(dir, "ffmpeg");
		writeFileSync(bin, "");
		chmodSync(bin, 0o755);
		expect(await getUsbCaptureStatus({ platform: "linux", hasV4l2: false, envPath: relative(process.cwd(), dir) })).toEqual({
			available: true,
			mode: "ffmpeg",
		});
	});

	it("ignores v4l2 on Windows and reports ffmpeg não instalado when absent", async () => {
		expect(await getUsbCaptureStatus({ platform: "win32", hasV4l2: true, envPath: "" })).toEqual({
			available: false,
			mode: "missing",
			message: "ffmpeg não instalado",
		});
		const dir = makeTempDir();
		writeFileSync(join(dir, "ffmpeg.exe"), "");
		expect(await getUsbCaptureStatus({ platform: "win32", hasV4l2: true, envPath: dir })).toEqual({
			available: true,
			mode: "ffmpeg",
		});
	});
});
