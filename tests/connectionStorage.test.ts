import type { Camera } from "@shared/camera.types";
import { plaintextBackupCameraSchema, storedCameraSchema } from "@shared/schemas";
import { expect, it } from "vitest";
import { decryptStoredCamera, encryptCamera, prepareCameraMigration } from "../src/main/storage/connectionStorage";

const cipher = {
	encrypt: (text: string) => Buffer.from(text).toString("base64"),
	decrypt: (text: string) => Buffer.from(text, "base64").toString(),
};
const camera: Camera = {
	id: "one",
	name: "Portão",
	sourceType: "onvif",
	xaddrs: "http://192.168.0.5/onvif/device_service",
	username: "ana",
	password: "key",
	lowQualitySource: "rtsp://ana:key@192.168.0.5/sd",
	highQualitySource: "rtsp://ana:key@192.168.0.5/hd",
	enabled: true,
	fitMode: "contain",
	orientation: { rotation: 90, mirrored: true },
	deviceId: "urn:uuid:11223344",
	createdAt: "a",
	updatedAt: "b",
};

it("guarda a posição da imagem, e o identificador só dentro da parte protegida", () => {
	const stored = storedCameraSchema.parse(JSON.parse(JSON.stringify(encryptCamera(camera, cipher))));
	expect(JSON.stringify(stored)).not.toContain("11223344");
	expect(decryptStoredCamera(stored, cipher)).toEqual(camera);
	expect(prepareCameraMigration([stored], cipher).needsCommit).toBe(false);
});

it("câmeras de versões anteriores continuam abrindo", () => {
	const { orientation: _o, deviceId: _d, ...old } = camera;
	expect(decryptStoredCamera(encryptCamera(old, cipher), cipher)).toEqual(old);
});

it("uma posição inválida no arquivo não impede o app de abrir", () => {
	const stored = { ...encryptCamera(camera, cipher), orientation: { rotation: 45, mirrored: 1 } };
	expect(decryptStoredCamera(storedCameraSchema.parse(stored), cipher).orientation).toBeUndefined();
});

it("o backup leva a posição e o identificador", () => {
	expect(plaintextBackupCameraSchema.parse(camera)).toEqual(camera);
});
