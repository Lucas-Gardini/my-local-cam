import { reportExtrasSchema } from "@shared/schemas";
import { expect, it, vi } from "vitest";
import { codecName, compare, describeStats, type Sample } from "../src/renderer/src/lib/streamStats";

vi.mock("../src/renderer/src/lib/cleanVideoStream", () => ({}));

const sample = (at: number, frames: number, bytes: number): Sample => ({
	at,
	frames,
	bytes,
	mode: "MSE",
	codec: "hvc1.1.6.L93.B0",
	dropped: 2,
	hardware: true,
});

it("measures between two readings", () => {
	const first = compare(undefined, sample(0, 100, 1000));
	expect(first).toMatchObject({ fps: null, mbps: null, codec: "H.265" });
	const next = compare(sample(0, 100, 0), sample(3000, 175, 750_000));
	expect(next).toEqual({ mode: "MSE", codec: "H.265", fps: 25, mbps: 2, dropped: 2, hardware: true });
	expect(describeStats(next)).toBe("25 fps · 2 Mbps · H.265 · MSE · 2 quadros perdidos · placa de vídeo");
});

it("starts over when the counters do", () => {
	expect(compare(sample(0, 100, 900), sample(3000, 10, 90))).toMatchObject({ fps: null, mbps: null });
	expect(compare(sample(0, 1, 1), { ...sample(3000, 10, 90), mode: "WebRTC" })).toMatchObject({ fps: null });
	expect(compare(sample(0, 100, 900), sample(3000, 100, 900))).toMatchObject({ fps: 0, mbps: 0 });
});

it("says nothing about what the system does not tell", () => {
	expect(
		describeStats({ mode: "JPEG", codec: null, fps: null, mbps: null, dropped: null, hardware: null }),
	).toBe("JPEG");
});

it.each([
	["video/H264", "H.264"],
	["avc1.64001f", "H.264"],
	["video/H265", "H.265"],
	["hev1.1.6", "H.265"],
	["av01.0.05M.08", "AV1"],
	["video/AV1", "AV1"],
	["", null],
	["câmera da rua", null],
])("%s is %s", (raw, name) => expect(codecName(raw)).toBe(name));

it("only measures fit in the report", () => {
	const stats = compare(undefined, sample(0, 1, 1));
	const extras = { streams: [{ ...stats, name: "Garagem" }], log: false };
	expect(reportExtrasSchema.parse(extras)).toEqual({ streams: [stats], log: false });
	expect(reportExtrasSchema.safeParse({ streams: [{ ...stats, codec: "10.0.0.1:554/a" }], log: false }).success).toBe(false);
});
