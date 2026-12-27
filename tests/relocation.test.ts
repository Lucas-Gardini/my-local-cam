import type { Camera } from "@shared/camera.types";
import { expect, it } from "vitest";
import type { Discovered } from "../src/main/cameras/discovery";
import { changeHost, hostOf, locate, moveCamera } from "../src/main/cameras/relocation";

const make = (values: Partial<Camera> = {}): Camera => ({
	id: "one",
	name: "Portão",
	sourceType: "onvif",
	xaddrs: "http://192.168.0.5/onvif/device_service#channel=2",
	username: "ana",
	password: "k@y",
	lowQualitySource: "rtsp://ana:k%40y@192.168.0.5:554/sd?ip=192.168.0.5",
	highQualitySource: "rtsp://ana:k%40y@192.168.0.5:554/hd",
	enabled: true,
	fitMode: "contain",
	orientation: { rotation: 90, mirrored: false },
	deviceId: "urn:uuid:a",
	createdAt: "a",
	updatedAt: "b",
	...values,
});
const seen = (host: string, deviceId: string | null = "urn:uuid:a"): Discovered => ({
	kind: "onvif",
	host,
	address: `http://${host}/onvif`,
	name: null,
	model: null,
	channels: null,
	deviceId,
});

it("troca só o endereço do aparelho, sem mexer na senha nem no resto", () => {
	expect(changeHost("rtsp://ana:k%40y@192.168.0.5:554/sd?ip=192.168.0.5", "192.168.0.5", "192.168.0.9")).toBe(
		"rtsp://ana:k%40y@192.168.0.9:554/sd?ip=192.168.0.5",
	);
	expect(changeHost("xm://192.168.0.5:34567/:3", "192.168.0.5", "10.0.0.2")).toBe("xm://10.0.0.2:34567/:3");
	expect(changeHost("rtsp://192.168.0.50/sd", "192.168.0.5", "10.0.0.2")).toBe("rtsp://192.168.0.50/sd");
	expect(changeHost("rtsp://192.168.0.5", "192.168.0.5", "10.0.0.2")).toBe("rtsp://10.0.0.2");
	const { xaddrs, lowQualitySource, highQualitySource, updatedAt: _, ...rest } = moveCamera(make(), "192.168.0.9");
	expect([xaddrs, lowQualitySource, highQualitySource].map((s) => new URL(s ?? "").hostname)).toEqual(Array(3).fill("192.168.0.9"));
	expect(rest).toMatchObject({ id: "one", name: "Portão", password: "k@y", fitMode: "contain", orientation: { rotation: 90 } });
});
it("sabe o endereço de cada tipo de câmera", () => {
	expect(hostOf(make())).toBe("192.168.0.5");
	expect(hostOf(make({ sourceType: "rtsp", xaddrs: "" }))).toBe("192.168.0.5");
	expect(hostOf(make({ sourceType: "dvrip", xaddrs: "xm://10.0.0.2:34567/:0" }))).toBe("10.0.0.2");
	expect(hostOf(make({ sourceType: "rtsp", lowQualitySource: null, xaddrs: "" }))).toBeNull();
});
it("sugere o endereço novo quando só um aparelho responde com o identificador", () => {
	const camera = make();
	expect(locate(camera, [camera], [seen("192.168.0.9"), seen("192.168.0.7", "urn:uuid:b"), seen("192.168.0.8", null)])).toEqual({
		state: "moved",
		from: "192.168.0.5",
		to: "192.168.0.9",
	});
});
it("não sugere quando a câmera ainda responde no endereço antigo", () => {
	const camera = make();
	expect(locate(camera, [camera], [seen("192.168.0.5"), seen("192.168.0.9")])).toEqual({ state: "same" });
});
it("não escolhe entre dois aparelhos com o mesmo identificador", () => {
	const camera = make();
	expect(locate(camera, [camera], [seen("192.168.0.8"), seen("192.168.0.9")])).toEqual({ state: "ambiguous" });
});
it("não sugere o endereço de outra câmera cadastrada", () => {
	const camera = make();
	const other = make({ id: "two", xaddrs: "http://192.168.0.9/onvif" });
	expect(locate(camera, [camera, other], [seen("192.168.0.9")])).toEqual({ state: "missing" });
});
it("não procura uma câmera sem identificador", () => {
	const camera = make({ deviceId: undefined });
	expect(locate(camera, [camera], [seen("192.168.0.9", null)])).toEqual({ state: "missing" });
});
