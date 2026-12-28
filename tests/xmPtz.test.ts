import { afterEach, expect, it, vi } from "vitest";
import type { Camera } from "@shared/camera.types";
import { ptz, ptzCapabilities, ptzPositions, stopCameraOperations } from "../src/main/cameras/devices";
import { ptzCommand } from "../src/main/cameras/xmPtz";
// @ts-expect-error plain script shared with the smoke test
import { startDvr } from "../scripts/dvr.cjs";

let dvr: { port: number; log: { logins: number; refused: number; ptz: string[]; open: number }; drop(): void; stop(): void };
async function open(options: object = {}, camera: Partial<Camera> = {}) {
	dvr = await startDvr(options);
	return {
		id: "xm", sourceType: "dvrip", enabled: true, updatedAt: "1", username: "admin", password: "segredo",
		xaddrs: `xm://127.0.0.1:${dvr.port}/:2`, ...camera,
	} as Camera;
}
afterEach(async () => {
	await stopCameraOperations();
	dvr?.stop();
});
const move = (x: number, y: number, zoom = 0) => ({ x, y, zoom });

it("traduz a direção e a velocidade para o DVR", () => {
	expect(ptzCommand(move(0, 0.5))).toEqual({ command: "DirectionUp", step: 4 });
	expect(ptzCommand(move(-1, 0))).toEqual({ command: "DirectionLeft", step: 8 });
	expect(ptzCommand(move(0.25, -0.25))).toEqual({ command: "DirectionRightDown", step: 2 });
	// A stick is never perfectly straight.
	expect(ptzCommand(move(0.9, 0.1)).command).toBe("DirectionRight");
	expect(ptzCommand(move(0, 0, 0.01))).toEqual({ command: "ZoomTile", step: 1 });
	expect(ptzCommand(move(0, 0, -1))).toEqual({ command: "ZoomWide", step: 8 });
});
it("move e para no canal certo, com um login só", async () => {
	const camera = await open();
	expect(await ptzCapabilities(camera)).toEqual({ panTilt: true, zoom: true, unconfirmed: true });
	await ptz(camera, move(-0.5, 0));
	await ptz(camera, move(-0.5, 0));
	await ptz(camera, null);
	await ptz(camera, null);
	expect(dvr.log.ptz).toEqual(["DirectionLeft 65535 4 canal 2", "DirectionLeft -1 4 canal 2"]);
	expect(dvr.log.logins).toBe(1);
	expect(await ptzPositions(camera)).toBeNull();
});
it("trocar de direção para a anterior antes", async () => {
	const camera = await open();
	await ptzCapabilities(camera);
	await ptz(camera, move(0, 1));
	await ptz(camera, move(0, 0, 0.5));
	await ptz(camera, null);
	expect(dvr.log.ptz.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual([
		"DirectionUp 65535", "DirectionUp -1", "ZoomTile 65535", "ZoomTile -1",
	]);
});
it("se a conexão cair com a câmera girando, entra de novo só para parar", async () => {
	const camera = await open();
	await ptzCapabilities(camera);
	await ptz(camera, move(1, 0));
	dvr.drop();
	await ptz(camera, null);
	expect(dvr.log.ptz.at(-1)).toMatch(/^DirectionRight -1/);
	expect(dvr.log.logins).toBe(2);
});
it("sem renovação, para em 1,5 s", async () => {
	const camera = await open();
	await ptzCapabilities(camera);
	await ptz(camera, move(1, 0));
	await vi.waitFor(() => expect(dvr.log.ptz.at(-1)).toMatch(/-1/), { timeout: 2500 });
});
it("bloquear o app para a câmera e fecha a conexão", async () => {
	const camera = await open();
	await ptzCapabilities(camera);
	await ptz(camera, move(1, 0));
	await stopCameraOperations();
	expect(dvr.log.ptz.at(-1)).toMatch(/^DirectionRight -1/);
	await vi.waitFor(() => expect(dvr.log.open).toBe(0));
	await expect(ptz(camera, move(1, 0))).rejects.toThrow();
});
it("não insiste em uma senha recusada, até a câmera ser editada", async () => {
	const camera = await open({ password: "outra" });
	for (let i = 0; i < 3; i++) await expect(ptzCapabilities(camera)).rejects.toThrow();
	expect(dvr.log.refused).toBe(1);
	await ptzCapabilities({ ...camera, password: "outra", updatedAt: "2" });
	expect(dvr.log.logins).toBe(1);
});
