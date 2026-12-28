import { describe, expect, it } from "vitest";
import { addressOf } from "../src/main/alerts/reach";
import { resolveCameraSources } from "../src/main/cameras/cameraResolver";
import { isAllowedBackupSource, prepareInput } from "../src/main/cameras/destinations";
import { hasOnvif, hasPtz, hostOf } from "../src/main/cameras/relocation";
import { storedCameraSchema } from "../src/shared/schemas";
import { buildTapoUrl, isTapoAddress, parseTapoAddress } from "../src/shared/tapo";
import { isUsbAddress, MAX_USB_INDEX, normalizeUsbAddress, parseUsbAddress } from "../src/shared/usb";

describe("tapo address helpers", () => {
	it("detects tapo:// addresses case-insensitively", () => {
		expect(isTapoAddress("TAPO://192.168.1.50")).toBe(true);
		expect(isTapoAddress("  tapo://192.168.1.50:443")).toBe(true);
		expect(isTapoAddress("rtsp://192.168.1.50")).toBe(false);
	});

	it("parses host with optional port and trailing slash", () => {
		expect(parseTapoAddress("tapo://192.168.1.50")).toEqual({ host: "192.168.1.50" });
		expect(parseTapoAddress("tapo://192.168.1.50:8443/")).toEqual({
			host: "192.168.1.50",
			port: 8443,
		});
	});

	it.each([
		"tapo://user:pass@192.168.1.50",
		"tapo://192.168.1.50:0",
		"tapo://192.168.1.50:70000",
		"tapo://192.168.1.50/path",
		"tapo://192.168.1.50?x=1",
		"tapo://192.168.1.50#frag",
		"tapo://host%20name",
		"tapo://",
	])("rejects invalid tapo address %s", (address) => {
		expect(() => parseTapoAddress(address)).toThrow();
	});

	it("builds tapo URLs with percent-encoded credentials and optional username", () => {
		expect(
			buildTapoUrl({
				host: "192.168.1.50",
				subtype: 1,
				username: "",
				password: "p@s:/?#word",
			}),
		).toBe("tapo://p%40s%3A%2F%3F%23word@192.168.1.50?subtype=1");

		expect(
			buildTapoUrl({
				host: "192.168.1.50",
				port: 443,
				subtype: 0,
				username: "admin",
				password: "ABC",
			}),
		).toBe("tapo://admin:ABC@192.168.1.50:443?subtype=0");
	});
});

describe("usb address helpers", () => {
	it("detects usb:// addresses case-insensitively", () => {
		expect(isUsbAddress("USB://0")).toBe(true);
		expect(isUsbAddress("ffmpeg:device?video=0")).toBe(false);
	});

	it("parses valid indices 0..MAX_USB_INDEX with optional trailing slash", () => {
		expect(MAX_USB_INDEX).toBe(63);
		expect(parseUsbAddress("usb://0")).toEqual({ index: 0 });
		expect(parseUsbAddress("usb://63/")).toEqual({ index: 63 });
		expect(normalizeUsbAddress(2)).toBe("usb://2");
	});

	it.each([
		"usb://-1",
		"usb://64",
		"usb://00",
		"usb://01",
		"usb://0#video=copy",
		"usb://0?x=1",
		"usb://0/extra",
		"usb://user@0",
		"usb://abc",
		"usb://",
	])("rejects invalid usb address %s", (address) => {
		expect(() => parseUsbAddress(address)).toThrow();
	});
});

describe("cameraSourceTypeSchema", () => {
	const base = {
		id: "cam-1",
		name: "Cam",
		connectionEncrypted: "enc",
		enabled: true,
		createdAt: "",
		updatedAt: "",
	};

	it.each(["http", "tapo", "usb"] as const)("accepts sourceType %s", (sourceType) => {
		expect(storedCameraSchema.safeParse({ ...base, sourceType }).success).toBe(true);
	});

	it.each(["exec", "ffmpeg", "v4l2", "echo"])("rejects sourceType %s", (sourceType) => {
		expect(storedCameraSchema.safeParse({ ...base, sourceType }).success).toBe(false);
	});
});

describe("resolveCameraSources for new sources", () => {
	it("resolves HTTP/MJPEG stream URLs with credential injection and cross-fill", async () => {
		const resolved = await resolveCameraSources({
			name: "ESP32",
			xaddrs: "",
			username: "u",
			password: "p",
			low_quality_url: "http://192.168.1.20/stream",
			high_quality_url: "",
		});
		expect(resolved).toEqual({
			sourceType: "http",
			lowSource: "http://u:p@192.168.1.20/stream",
			highSource: "http://u:p@192.168.1.20/stream",
		});
	});

	it("resolves HTTPS stream URLs as http sourceType", async () => {
		const resolved = await resolveCameraSources({
			name: "Octo",
			xaddrs: "",
			username: "",
			password: "",
			low_quality_url: "",
			high_quality_url: "https://192.168.1.20/mjpeg",
		});
		expect(resolved).toEqual({
			sourceType: "http",
			lowSource: "https://192.168.1.20/mjpeg",
			highSource: "https://192.168.1.20/mjpeg",
		});
	});

	it("resolves native tapo:// cameras to subtype 1 (SD) and subtype 0 (HD)", async () => {
		const resolved = await resolveCameraSources({
			name: "Tapo",
			xaddrs: "tapo://192.168.1.50",
			username: "",
			password: "secret",
			low_quality_url: "",
			high_quality_url: "",
		});
		expect(resolved).toEqual({
			sourceType: "tapo",
			lowSource: "tapo://secret@192.168.1.50?subtype=1",
			highSource: "tapo://secret@192.168.1.50?subtype=0",
		});
	});

	it("rejects tapo:// cameras with empty password", async () => {
		await expect(
			resolveCameraSources({
				name: "Tapo",
				xaddrs: "tapo://192.168.1.50",
				username: "",
				password: "",
				low_quality_url: "",
				high_quality_url: "",
			}),
		).rejects.toThrow();
	});

	it("resolves usb:// cameras to normalized usb://N", async () => {
		const resolved = await resolveCameraSources({
			name: "Webcam",
			xaddrs: "usb://0/",
			username: "",
			password: "",
			low_quality_url: "",
			high_quality_url: "",
		});
		expect(resolved).toEqual({
			sourceType: "usb",
			lowSource: "usb://0",
			highSource: "usb://0",
		});
	});

	it("rejects dangerous schemes in resolveCameraSources", async () => {
		for (const bad of ["exec:echo hi", "EXEC://foo", "ffmpeg:device?video=0", "FFmpeg:rtsp://a", "v4l2:device?video=/dev/video0"]) {
			await expect(
				resolveCameraSources({
					name: "Bad",
					xaddrs: bad,
					username: "",
					password: "",
					low_quality_url: "",
					high_quality_url: "",
				}),
			).rejects.toThrow();
		}
	});
});

describe("prepareInput allowlist and credential retention", () => {
	const baseInput = {
		name: "Cam",
		xaddrs: "",
		username: "",
		password: "",
		lowQualityUrl: "",
		highQualityUrl: "",
	};

	it.each([
		"exec:echo hi",
		"EXEC://foo",
		"ffmpeg:device?video=0",
		"FFmpeg:rtsp://a",
		"v4l2:device?video=/dev/video0",
		"echo:test",
		"expr:test",
		"rtmp://host/live",
	])("rejects forbidden scheme %s in xaddrs and URLs", (bad) => {
		expect(() => prepareInput({ ...baseInput, xaddrs: bad })).toThrow();
		expect(() => prepareInput({ ...baseInput, lowQualityUrl: bad })).toThrow();
		expect(() => prepareInput({ ...baseInput, highQualityUrl: bad })).toThrow();
	});

	it("rejects mixing http(s) and rtsp quality URLs", () => {
		expect(() =>
			prepareInput({
				...baseInput,
				lowQualityUrl: "http://192.168.1.20/sd",
				highQualityUrl: "rtsp://192.168.1.20/hd",
			}),
		).toThrow();
	});

	it("rejects explicit quality URLs when xaddrs is tapo:// or usb://", () => {
		expect(() =>
			prepareInput({
				...baseInput,
				xaddrs: "tapo://192.168.1.50",
				password: "pw",
				lowQualityUrl: "rtsp://192.168.1.50/stream1",
			}),
		).toThrow();
		expect(() =>
			prepareInput({
				...baseInput,
				xaddrs: "usb://0",
				lowQualityUrl: "http://192.168.1.20/sd",
			}),
		).toThrow();
	});

	it("retains password when editing http and tapo cameras without retyping password", () => {
		const httpCurrent = {
			id: "1",
			name: "HTTP",
			sourceType: "http" as const,
			xaddrs: "",
			username: "u",
			password: "secret",
			lowQualitySource: "http://u:secret@192.168.1.20/sd",
			highQualitySource: "http://u:secret@192.168.1.20/hd",
			enabled: true,
			fitMode: "cover" as const,
			createdAt: "",
			updatedAt: "",
		};
		expect(
			prepareInput(
				{
					...baseInput,
					username: "u",
					lowQualityUrl: "http://192.168.1.20/sd",
					highQualityUrl: "http://192.168.1.20/hd",
				},
				httpCurrent,
			).password,
		).toBe("secret");
		expect(() =>
			prepareInput(
				{
					...baseInput,
					username: "u",
					lowQualityUrl: "http://192.168.1.99/sd",
				},
				httpCurrent,
			),
		).toThrow();

		const tapoCurrent = {
			...httpCurrent,
			sourceType: "tapo" as const,
			xaddrs: "tapo://192.168.1.50",
			lowQualitySource: "tapo://u:secret@192.168.1.50?subtype=1",
			highQualitySource: "tapo://u:secret@192.168.1.50?subtype=0",
		};
		expect(
			prepareInput(
				{
					...baseInput,
					xaddrs: "tapo://192.168.1.50",
					username: "u",
				},
				tapoCurrent,
			).password,
		).toBe("secret");
		expect(() =>
			prepareInput(
				{
					...baseInput,
					xaddrs: "tapo://192.168.1.50",
					username: "other",
				},
				tapoCurrent,
			),
		).toThrow();
	});
});

describe("isAllowedBackupSource", () => {
	it("accepts only exact schemes per sourceType", () => {
		expect(isAllowedBackupSource("rtsp", "rtsp://192.168.1.1/s")).toBe(true);
		expect(isAllowedBackupSource("rtsp", "http://192.168.1.1/s")).toBe(false);
		expect(isAllowedBackupSource("onvif", "rtsp://192.168.1.1/s")).toBe(true);
		expect(isAllowedBackupSource("dvrip", "dvrip://u:p@192.168.1.1:34567?channel=0&subtype=0")).toBe(true);
		expect(isAllowedBackupSource("http", "http://192.168.1.1/mjpeg")).toBe(true);
		expect(isAllowedBackupSource("http", "https://192.168.1.1/mjpeg")).toBe(true);
		expect(isAllowedBackupSource("http", "rtsp://192.168.1.1/s")).toBe(false);
		expect(isAllowedBackupSource("http", "http://192.168.1.1/mjpeg#frag")).toBe(false);
		expect(isAllowedBackupSource("tapo", "tapo://p@192.168.1.1?subtype=0")).toBe(true);
		expect(isAllowedBackupSource("tapo", "tapo://u:p@192.168.1.1:443?subtype=1")).toBe(true);
		expect(isAllowedBackupSource("usb", "usb://0")).toBe(true);
		expect(isAllowedBackupSource("usb", "ffmpeg:device?video=0#video=h264")).toBe(false);
		expect(isAllowedBackupSource("usb", "v4l2:device?video=/dev/video0")).toBe(false);
		expect(isAllowedBackupSource("usb", "usb://0#x")).toBe(false);
	});

	it.each(["exec:calc", "EXEC://a", "ffmpeg:device?video=0", "FFMPEG:rtsp://a", "v4l2:device?video=/dev/video0"])(
		"rejects dangerous source %s for every sourceType",
		(source) => {
			for (const type of ["rtsp", "onvif", "dvrip", "http", "tapo", "usb"] as const) {
				expect(isAllowedBackupSource(type, source)).toBe(false);
			}
		},
	);
});

describe("reach and relocation for new sources", () => {
	it("uses port 8800 for tapo and returns null for usb", () => {
		expect(addressOf("tapo://p@192.168.1.50?subtype=0")).toEqual({
			host: "192.168.1.50",
			port: 8800,
		});
		expect(addressOf("usb://0")).toBeNull();
	});

	it("handles hostOf, hasOnvif, and hasPtz for http, tapo, and usb", () => {
		const httpCam = {
			sourceType: "http" as const,
			xaddrs: "",
			lowQualitySource: "http://192.168.1.20/stream",
		};
		const tapoCam = {
			sourceType: "tapo" as const,
			xaddrs: "tapo://192.168.1.50",
			lowQualitySource: "tapo://pw@192.168.1.50?subtype=1",
		};
		const usbCam = {
			sourceType: "usb" as const,
			xaddrs: "usb://0",
			lowQualitySource: "usb://0",
		};
		expect(hostOf(httpCam)).toBe("192.168.1.20");
		expect(hostOf(tapoCam)).toBe("192.168.1.50");
		expect(hostOf(usbCam)).toBeNull();
		expect(hasOnvif(httpCam)).toBe(false);
		expect(hasOnvif(tapoCam)).toBe(false);
		expect(hasOnvif(usbCam)).toBe(false);
		expect(hasPtz(httpCam)).toBe(false);
		expect(hasPtz(tapoCam)).toBe(false);
		expect(hasPtz(usbCam)).toBe(false);
	});
});
