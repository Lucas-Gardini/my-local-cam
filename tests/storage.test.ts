import { it, expect } from "vitest";
import { cameraInputSchema } from "@shared/schemas";
import { validateReferences } from "../src/main/storage/references";
import { seal, open } from "../src/main/settings/portable";
it("rejects incomplete camera", () => expect(cameraInputSchema.safeParse({ name: "A" }).success).toBe(false));
it("rejects missing cameras and duplicate IDs", () => {
	expect(() => validateReferences([], [{ id: "a", tiles: [{ id: "t", cameraId: "x" }] }], null)).toThrow();
	expect(() => validateReferences([{ id: "a" }, { id: "a" }], [], null)).toThrow();
	expect(() => validateReferences([], [], "missing")).toThrow();
});
it("authenticates portable backups", async () => {
	const data = await seal("conteúdo", "uma senha longa");
	expect(await open(data, "uma senha longa")).toBe("conteúdo");
	await expect(open(data, "outra senha")).rejects.toThrow();
	await expect(
		open({ ...data, tag: Buffer.alloc(16).toString("base64") }, "uma senha longa"),
	).rejects.toThrow();
});
