import { expect, it } from "vitest";
import {
	checkImportFile,
	failedOnly,
	MAX_IMPORT_BYTES,
	parseCameraImport,
} from "../src/shared/cameraImport";

const camera = (name: string) => ({
	name,
	xaddrs: "http://192.0.2.1",
	username: "admin",
	password: "segredo",
});

it("aceita a mesma lista com espaços ou BOM no início", () => {
	const json = JSON.stringify([camera("A"), camera("B")]);
	expect(parseCameraImport(`\uFEFF\n${json}\n`)).toEqual(parseCameraImport(json));
	expect(parseCameraImport(json).map((c) => c.name)).toEqual(["A", "B"]);
});

it.each([
	["", /vazio/i],
	["  \n", /vazio/i],
	["[{", /JSON inválido/],
	["[]", /nenhuma câmera/],
	['{"name":"A"}', /lista de câmeras/],
	["null", /lista de câmeras/],
	['[{"name":"A"}]', /câmera 1.*xaddrs/],
	["[1]", /câmera 1/],
	['{"format":"mylocalcam-backup","version":1,"cameras":[]}', /Backup e restauração/],
	['{"format":"mylocalcam-protected","version":1,"data":""}', /Backup e restauração/],
	['{"cameras":[],"layouts":[],"selectedLayoutId":null}', /Backup e restauração/],
])("explica o problema de %j", (json, message) => {
	expect(() => parseCameraImport(json)).toThrow(message);
});

it("não repete senhas na mensagem de erro", () => {
	const json = JSON.stringify([{ ...camera("A"), xaddrs: 5 }]);
	let message = "";
	try {
		parseCameraImport(json);
	} catch (error) {
		message = String(error);
	}
	expect(message).toMatch(/xaddrs/);
	expect(message).not.toContain("segredo");
});

it("recusa arquivo vazio ou grande demais antes de ler", () => {
	expect(() => checkImportFile(0)).toThrow(/vazio/i);
	expect(() => checkImportFile(MAX_IMPORT_BYTES + 1)).toThrow(/1 MB/);
	expect(() => checkImportFile(MAX_IMPORT_BYTES)).not.toThrow();
});

it("guarda só as câmeras que falharam, mesmo com nomes iguais", () => {
	const json = JSON.stringify([camera("A"), { ...camera("A"), xaddrs: "falhou" }]);
	const rest = parseCameraImport(failedOnly(json, [{ index: 1 }]));
	expect(rest.map((c) => c.xaddrs)).toEqual(["falhou"]);
});
