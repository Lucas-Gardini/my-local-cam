import { expect, it } from "vitest";
import {
	cameraMove,
	isTurned,
	type Orientation,
	pictureMatrix,
	pictureSize,
	videoTransform,
} from "../src/shared/orientation";

const at = (rotation: Orientation["rotation"], mirrored = false): Orientation => ({ rotation, mirrored });
/** Where a point of the video ends up in the picture. */
function place(orientation: Orientation, x: number, y: number) {
	const [a, b, c, d, e, f] = pictureMatrix(orientation, 1600, 900);
	return [a * x + c * y + e, b * x + d * y + f].map((n) => n + 0);
}

it("troca largura e altura só quando a imagem fica de lado", () => {
	expect(pictureSize(at(0), 1600, 900)).toEqual({ width: 1600, height: 900 });
	expect(pictureSize(at(90), 1600, 900)).toEqual({ width: 900, height: 1600 });
	expect(pictureSize(at(180), 1600, 900)).toEqual({ width: 1600, height: 900 });
	expect(isTurned(at(270))).toBe(true);
	expect(isTurned(at(180, true))).toBe(false);
});

it("gira em sentido horário e espelha o que está na tela", () => {
	// Top left corner of the video.
	expect(place(at(0), 0, 0)).toEqual([0, 0]);
	expect(place(at(90), 0, 0)).toEqual([900, 0]);
	expect(place(at(180), 0, 0)).toEqual([1600, 900]);
	expect(place(at(270), 0, 0)).toEqual([0, 1600]);
	expect(place(at(0, true), 0, 0)).toEqual([1600, 0]);
	expect(place(at(90, true), 0, 0)).toEqual([0, 0]);
});

it("mantém a imagem inteira dentro da foto em todas as posições", () => {
	for (const rotation of [0, 90, 180, 270] as const)
		for (const mirrored of [false, true]) {
			const { width, height } = pictureSize(at(rotation, mirrored), 1600, 900);
			const corners = [place(at(rotation, mirrored), 0, 0), place(at(rotation, mirrored), 1600, 900)];
			expect(corners.map(([x]) => x).sort((a, b) => a - b)).toEqual([0, width]);
			expect(corners.map(([, y]) => y).sort((a, b) => a - b)).toEqual([0, height]);
		}
});

it("não aplica transformação na posição normal", () => {
	expect(videoTransform(at(0))).toBe("");
	expect(videoTransform(at(90))).toBe("rotate(90deg)");
	expect(videoTransform(at(180, true))).toBe("scaleX(-1) rotate(180deg)");
});

it("o PTZ segue a direção vista na tela", () => {
	const names: Record<string, string> = { "0,1": "up", "1,0": "right", "0,-1": "down", "-1,0": "left" };
	const all = (orientation: Orientation) =>
		[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, y]) => {
			const move = cameraMove({ x, y, zoom: 0 }, orientation);
			return names[`${move.x},${move.y}`];
		});
	expect(all(at(0))).toEqual(["up", "right", "down", "left"]);
	// Turned clockwise, the right of the screen is the top of the video.
	expect(all(at(90))).toEqual(["left", "up", "right", "down"]);
	expect(all(at(180))).toEqual(["down", "left", "up", "right"]);
	expect(all(at(270))).toEqual(["right", "down", "left", "up"]);
	expect(all(at(0, true))).toEqual(["up", "left", "down", "right"]);
	expect(all(at(90, true))).toEqual(["left", "down", "right", "up"]);
	expect(cameraMove({ x: 0, y: 0, zoom: 1 }, at(180, true))).toEqual({ x: 0, y: 0, zoom: 1 });
	expect(cameraMove({ x: 0.5, y: 0.2, zoom: 0 }, at(90))).toEqual({ x: -0.2, y: 0.5, zoom: 0 });
});
