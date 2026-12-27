import { expect, it } from "vitest";
import { chosenCameras } from "../src/main/remote/shared";

const camera = (id: string, enabled = true) => ({ id, enabled });

it("mudar as câmeras liberadas não esquece a que está pausada", () => {
	const cameras = [camera("a"), camera("b", false), camera("c"), camera("d", false)];
	// The screen lists only the cameras in use, so "b" is missing from what it sends.
	expect(chosenCameras(["a", "c"], ["a", "b"], cameras)).toEqual(["a", "c", "b"]);
	expect(chosenCameras([], ["a", "b"], cameras)).toEqual(["b"]);
});

it("no primeiro uso libera as câmeras ativas, e sem escolha nova mantém a atual", () => {
	const cameras = [camera("a"), camera("b", false)];
	expect(chosenCameras(undefined, null, cameras)).toEqual(["a"]);
	expect(chosenCameras(undefined, ["b"], cameras)).toEqual(["b"]);
});
