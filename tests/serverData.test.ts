import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openJsonStore } from "../src/server/files";
import { openCipher } from "../src/server/key";

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-servidor-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

it("creates the key once and hides the text with it", () => {
	const file = path.join(folder, "chave");
	const cipher = openCipher(file, false);
	const secret = cipher.encrypt("senha da câmera");
	expect(readFileSync(file)).toHaveLength(32);
	if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
	expect(secret).not.toBe(cipher.encrypt("senha da câmera"));
	expect(Buffer.from(secret, "base64").toString("latin1")).not.toContain("senha");
	expect(openCipher(file, true).decrypt(secret)).toBe("senha da câmera");
	const broken = Buffer.from(secret, "base64");
	broken[broken.length - 1] ^= 1;
	expect(() => cipher.decrypt(broken.toString("base64"))).toThrow();
});

it("never replaces a lost or damaged key when there is something it should open", () => {
	const file = path.join(folder, "chave");
	expect(() => openCipher(file, true)).toThrow(/chave/);
	writeFileSync(file, "curta");
	expect(() => openCipher(file, false)).toThrow(/chave/);
});

it("keeps what was saved between two starts, and tells who listens", () => {
	const file = path.join(folder, "dados.json");
	const store = openJsonStore(file, { a: 1, lista: [] as string[] });
	let heard = 0;
	store.onDidChange("lista", () => heard++);
	store.set("lista", ["x"]);
	store.set("a", 2);
	expect(heard).toBe(1);
	store.get("lista").push("não salvo");
	expect(openJsonStore(file, { a: 1, lista: [] as string[], nova: true }).store).toEqual({ a: 2, lista: ["x"], nova: true });
	if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
});

it("does not start over when the file is damaged", () => {
	const file = path.join(folder, "dados.json");
	writeFileSync(file, '{"a":');
	expect(() => openJsonStore(file, { a: 1 })).toThrow(/dados\.json/);
	expect(readFileSync(file, "utf8")).toBe('{"a":');
});
