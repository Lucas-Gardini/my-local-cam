import { expect, it, vi } from "vitest";
import { photographAll, registerPhoto } from "../src/renderer/src/lib/photos";

const picture = () => Promise.resolve(new Blob(["x"]));

it("fotografa cada câmera com imagem e conta as que falharam", async () => {
	const save = vi.fn(async (id: string) => {
		if (id === "b") throw new Error("disco cheio");
	});
	const off = [registerPhoto("a", picture), registerPhoto("b", picture), registerPhoto("c", () => Promise.reject(new Error()))];
	expect(await photographAll(save)).toEqual({ saved: 1, failed: 2, message: "disco cheio" });
	expect(save.mock.calls.map(([id]) => id)).toEqual(["a", "b"]);
	for (const stop of off) stop();
	expect(await photographAll(save)).toEqual({ saved: 0, failed: 0 });
});
