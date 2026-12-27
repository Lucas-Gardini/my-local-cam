import { scryptSync } from "node:crypto";
import { expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/main/settings/passwordService";

it("confere a senha com o que foi salvo", async () => {
	const stored = await hashPassword("minha senha");
	expect(stored).not.toContain("minha");
	expect(await verifyPassword("minha senha", stored)).toBe(true);
	expect(await verifyPassword("outra", stored)).toBe(false);
	expect(await verifyPassword("minha senha", "estragado")).toBe(false);
});

it("continua aceitando a senha salva pelas versões anteriores", async () => {
	const salt = Buffer.alloc(16, 7);
	const stored = `${salt.toString("hex")}:${scryptSync("antiga", salt, 64).toString("hex")}`;
	expect(await verifyPassword("antiga", stored)).toBe(true);
});

it("não ocupa o processo principal durante a conta", async () => {
	const stored = await hashPassword("x");
	let finished = false;
	const pending = verifyPassword("x", stored).then(() => {
		finished = true;
	});
	await new Promise((resolve) => setImmediate(resolve));
	expect(finished).toBe(false);
	await pending;
});
