import { afterEach, expect, it } from "vitest";
import type { Camera } from "@shared/camera.types";
import { resolveOnvifCamera } from "../src/main/cameras/onvifResolver";
import { hasOnvif, hasPtz } from "../src/main/cameras/relocation";
import { ptzPositionNameSchema } from "@shared/schemas";
import { ptz, ptzCapabilities, ptzGoTo, ptzPositions, ptzSavePosition, stopCameraOperations } from "../src/main/cameras/devices";
// @ts-expect-error plain script shared with the smoke test
import { startOnvif } from "../scripts/onvif.cjs";

let device: { xaddrs: string; log: string[]; saved: Map<string, string>; stop(): void };
async function open(options: object) {
	device = await startOnvif({ url: "rtsp://127.0.0.1:9/x", ...options });
	const camera = { id: "ptz", sourceType: "onvif", enabled: true, updatedAt: "1", username: "", password: "", xaddrs: device.xaddrs } as Camera;
	expect(await ptzCapabilities(camera)).toEqual({ panTilt: true, zoom: false });
	return camera;
}
afterEach(async () => {
	await stopCameraOperations();
	device.stop();
});

it("oferece PTZ com URLs RTSP digitadas, só se o ONVIF for do mesmo aparelho", async () => {
	const camera = { ...(await open({})), id: "rtsp", sourceType: "rtsp", lowQualitySource: "rtsp://u:p@127.0.0.1:554/onvif2" } as Camera;
	expect(hasOnvif(camera)).toBe(true);
	expect(await ptzCapabilities(camera)).toEqual({ panTilt: true, zoom: false });
	const other = { ...camera, lowQualitySource: "rtsp://u:p@127.0.0.2:554/onvif2" };
	expect(hasOnvif(other)).toBe(false);
	await expect(ptzCapabilities(other)).rejects.toThrow();
	expect(hasOnvif({ ...camera, xaddrs: "" })).toBe(false);
	const xm = { ...camera, sourceType: "dvrip", xaddrs: "xm://127.0.0.1:34567/:0" } as Camera;
	expect([hasOnvif(xm), hasPtz(xm)]).toEqual([false, true]);
	expect([hasPtz(camera), hasPtz(other)]).toEqual([true, false]);
});
it("fala com câmeras baratas que derrubam perguntas e não descrevem o movimento", async () => {
	const camera = await open({ cheap: true });
	expect(await ptzPositions(camera)).toBeNull();
	await ptz(camera, { x: -0.5, y: 0, zoom: 0 });
	await ptz(camera, null);
	expect(device.log).toEqual(["mover"]);
	expect(await resolveOnvifCamera({ ...camera, name: "Garagem", low_quality_url: "", high_quality_url: "" })).toEqual({
		lowSource: "rtsp://127.0.0.1:9/x",
		highSource: "rtsp://127.0.0.1:9/x",
	});
});
it("lista e vai só a posições que a câmera informou", async () => {
	const camera = await open({ positions: [["001", "Portão"], ["a&b", "12"], ["9", ""]] });
	await expect(ptzGoTo(camera, "001")).rejects.toThrow();
	expect(await ptzPositions(camera)).toEqual({
		home: true,
		positions: expect.arrayContaining([
			{ token: "001", name: "Portão" },
			{ token: "a&b", name: "12" },
			{ token: "9", name: "Posição 9" },
		]),
	});
	await ptzGoTo(camera, "001");
	await ptzGoTo(camera, "a&b");
	await ptzGoTo(camera, null);
	await expect(ptzGoTo(camera, "outra")).rejects.toThrow();
	expect(device.log).toEqual(["ir 001", "ir a&b", "ir início"]);
});
it("avisa antes de substituir e não quebra com símbolos no nome", async () => {
	const camera = await open({ positions: [["1", "Portão"]] });
	const name = `Rua </PresetName> & "casa"`;
	const saved = await ptzSavePosition(camera, name, false);
	expect(saved.state).toBe("saved");
	expect(saved.current.positions.map((position) => position.name)).toEqual(["Portão", name]);
	expect(await ptzSavePosition(camera, "PORTÃO", false)).toMatchObject({ state: "exists" });
	expect(device.log).toHaveLength(1);
	expect(await ptzSavePosition(camera, "PORTÃO", true)).toMatchObject({ state: "saved" });
	expect(device.log.at(-1)).toBe("salvar 1 PORTÃO");
	expect(device.saved.size).toBe(2);
});
it("não substitui quando o nome vale para mais de uma posição", async () => {
	const camera = await open({ positions: [["1", "Portão"], ["2", "portão"]] });
	await expect(ptzSavePosition(camera, "Portão", true)).rejects.toThrow();
	expect(device.log).toEqual([]);
});
it("diz quando a câmera não guarda posições ou não tem posição inicial", async () => {
	let camera = await open({ positions: null });
	expect(await ptzPositions(camera)).toBeNull();
	device.stop();
	camera = await open({ home: false });
	expect(await ptzPositions(camera)).toEqual({ positions: [], home: false });
	await expect(ptzGoTo(camera, null)).rejects.toThrow();
});
it("bloquear o app corta o acesso às posições", async () => {
	const camera = await open({ positions: [["1", "Portão"]] });
	await ptzPositions(camera);
	await stopCameraOperations();
	await expect(ptzGoTo(camera, "1")).rejects.toThrow();
	await expect(ptzSavePosition(camera, "Rua", false)).rejects.toThrow();
	expect(device.log).toEqual([]);
});
it("recusa nomes vazios, longos ou com caracteres de controle", () => {
	expect(ptzPositionNameSchema.parse("  Rua ")).toBe("Rua");
	for (const name of [" ", "x".repeat(65), "a\nb"]) expect(ptzPositionNameSchema.safeParse(name).success).toBe(false);
});
