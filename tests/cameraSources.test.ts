import { describe, expect, it } from "vitest";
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
