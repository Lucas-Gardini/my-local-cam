import { describe, expect, it } from "vitest";
import { injectCredentials } from "../src/main/cameras/sourceUtils";
import { brandUrls, rtspBrands } from "../src/shared/rtspBrands";

describe("endereço RTSP pela marca", () => {
	it.each([
		["hikvision", 1, "/Streaming/Channels/101", "/Streaming/Channels/102"],
		["hikvision", 12, "/Streaming/Channels/1201", "/Streaming/Channels/1202"],
		["intelbras", 3, "/cam/realmonitor?channel=3&subtype=0", "/cam/realmonitor?channel=3&subtype=1"],
		["dahua", 1, "/cam/realmonitor?channel=1&subtype=0", "/cam/realmonitor?channel=1&subtype=1"],
		["tapo", 1, "/stream1", "/stream2"],
		["reolink", 2, "/Preview_02_main", "/Preview_02_sub"],
	])("%s, canal %i", (brand, channel, high, low) => {
		expect(brandUrls(brand, "192.168.0.10", channel)).toEqual({
			high: `rtsp://192.168.0.10:554${high}`,
			low: `rtsp://192.168.0.10:554${low}`,
		});
	});

	it("aceita outra porta e espaços em volta do endereço", () => {
		expect(brandUrls("tapo", " 192.168.0.10:8554 ", 1)?.high).toBe("rtsp://192.168.0.10:8554/stream1");
	});

	it("recusa o que não é só um endereço ou um canal", () => {
		for (const host of ["", "http://192.168.0.10", "ana:senha@192.168.0.10", "192.168.0.10/x", "a b", "cam:99999"])
			expect(brandUrls("tapo", host, 1), host).toBeNull();
		for (const channel of [0, -1, 1.5, Number.NaN]) expect(brandUrls("hikvision", "cam", channel)).toBeNull();
		expect(brandUrls("outra", "cam", 1)).toBeNull();
	});

	it("funciona com senhas que têm @, :, / e %", () => {
		const password = "a@b:c/d%2F?#é";
		for (const { id } of rtspBrands) {
			const url = new URL(injectCredentials(brandUrls(id, "192.168.0.10", 1)?.high ?? "", "ana@casa", password));
			expect(decodeURIComponent(url.password)).toBe(password);
			expect(decodeURIComponent(url.username)).toBe("ana@casa");
			expect(url.host).toBe("192.168.0.10:554");
		}
	});
});
