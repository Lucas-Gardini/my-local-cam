import { expect, it } from "vitest";
import { allowedCameras, chosenCameras, chosenForDevice, remoteLayouts } from "../src/main/remote/shared";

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

it("um aparelho sem escolha própria vê todas as liberadas, e os outros só as suas", () => {
	const shared = [camera("a"), camera("b")];
	expect(allowedCameras(shared, {})).toEqual(shared);
	expect(allowedCameras(shared, { cameraIds: ["b", "c"] })).toEqual([camera("b")]);
	expect(allowedCameras(shared, { cameraIds: [] })).toEqual([]);
});

it("escolher as câmeras de um aparelho não esquece as que não estão na tela agora", () => {
	expect(chosenForDevice(["a"], ["a", "pausada"], ["a", "b"])).toEqual(["a", "pausada"]);
	expect(chosenForDevice(["a"], undefined, ["a", "b"])).toEqual(["a"]);
	expect(chosenForDevice(null, ["a"], ["a", "b"])).toBeUndefined();
});

it("o layout vai só com as câmeras do aparelho, e some se não sobrar nenhuma", () => {
	const tile = (cameraId: string, x: number) => ({ id: `t${cameraId}`, cameraId, x, y: 0, width: 6, height: 4, quality: "low" as const });
	const layout = (id: string, ...tiles: ReturnType<typeof tile>[]) => ({ id, name: `Layout ${id}`, columns: 12, rowHeight: 80, tiles, createdAt: "", updatedAt: "" });
	expect(remoteLayouts([layout("1", tile("a", 0), tile("b", 6)), layout("2", tile("b", 0))], [camera("a")])).toEqual([
		{ id: "1", name: "Layout 1", tiles: [{ camera: "a", x: 0, y: 0, width: 6, height: 4 }] },
	]);
});
