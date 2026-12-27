import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { savePhoto } from "../src/main/photos/savePhoto";
import { photoName } from "../src/shared/photoName";

const at = new Date(2026, 11, 24, 21, 30, 5);
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(path.join(tmpdir(), "mylocalcam-fotos-"));
});
afterEach(() => rm(folder, { recursive: true }));

it("usa o nome da câmera e a data, sem caracteres que o Windows recusa", () => {
	expect(photoName("Garagem", at)).toBe("Garagem 2026-12-24 21-30-05.png");
	expect(photoName('Loja: "A"/B\\C*?|<x>\n', at)).toBe("Loja A B C x 2026-12-24 21-30-05.png");
	expect(photoName("..\\..\\fora", at)).toBe("fora 2026-12-24 21-30-05.png");
	expect(photoName("///", at)).toBe("Câmera 2026-12-24 21-30-05.png");
	expect(photoName("x".repeat(400), at).length).toBeLessThan(120);
});

it("nunca substitui uma foto que já existe", async () => {
	await savePhoto(folder, "Sala", png, at);
	await savePhoto(folder, "Sala", png, at);
	await savePhoto(folder, "Sala", png, at);
	expect((await readdir(folder)).sort()).toEqual([
		"Sala 2026-12-24 21-30-05 (2).png",
		"Sala 2026-12-24 21-30-05 (3).png",
		"Sala 2026-12-24 21-30-05.png",
	]);
	expect(new Uint8Array(await readFile(path.join(folder, "Sala 2026-12-24 21-30-05.png")))).toEqual(png);
});

it("grava só PNG e avisa quando a pasta sumiu", async () => {
	await expect(savePhoto(folder, "Sala", Uint8Array.from([1, 2, 3]), at)).rejects.toThrow();
	await expect(savePhoto(path.join(folder, "sumiu"), "Sala", png, at)).rejects.toThrow(/pasta/i);
	await writeFile(path.join(folder, "arquivo"), "");
	await expect(savePhoto(path.join(folder, "arquivo"), "Sala", png, at)).rejects.toThrow();
	expect(await readdir(folder)).toEqual(["arquivo"]);
});
