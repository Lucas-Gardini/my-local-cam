import { expect, it } from "vitest";
import { UPRIGHT } from "../src/shared/orientation";
import {
	axes,
	defaultLens,
	findCircle,
	type Lens,
	type Look,
	readFisheye,
	saveFisheye,
	settleLook,
	sourceOf,
	startLook,
} from "../src/renderer/src/lib/fisheye";

const lens = (change: Partial<Lens> = {}): Lens => ({ ...defaultLens(1000, 1000), ...change });
const look = (pan: number, tilt: number, fov = 60): Look => ({ pan, tilt, fov });
const middle = (at: Look, of: Lens, orientation = UPRIGHT) => sourceOf(0, 0, 1, at, of, orientation);
function expectAt(point: { x: number; y: number } | null, x: number, y: number) {
	expect(point).not.toBeNull();
	expect(point?.x).toBeCloseTo(x, 5);
	expect(point?.y).toBeCloseTo(y, 5);
}

it("no teto, olhar para baixo mostra o centro e o horizonte fica na borda", () => {
	expectAt(middle(look(0, -90), lens()), 0.5, 0.5);
	expectAt(middle(look(0, 0), lens()), 0.5, 0);
	expectAt(middle(look(90, 0), lens()), 1, 0.5);
	expectAt(middle(look(0, -45), lens()), 0.5, 0.25);
});

it("na parede, o centro é a frente e a direita fica à direita", () => {
	const wall = lens({ mount: "wall" });
	expectAt(middle(look(0, 0), wall), 0.5, 0.5);
	expectAt(middle(look(45, 0), wall), 0.75, 0.5);
	expectAt(middle(look(0, 45), wall), 0.5, 0.25);
});

it("na mesa, olhar para cima mostra o centro e girar à direita anda ao contrário na imagem", () => {
	const table = lens({ mount: "table" });
	expectAt(middle(look(0, 90), table), 0.5, 0.5);
	expectAt(middle(look(90, 0), table), 0, 0.5);
});

it("os três eixos da vista formam uma base sem espelhar", () => {
	for (const mount of ["ceiling", "wall", "table"] as const)
		for (const [pan, tilt] of [[0, 0], [30, -20], [-120, 50]]) {
			const [right, down, forward] = axes(look(pan, tilt), mount);
			const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
			for (const axis of [right, down, forward]) expect(dot(axis, axis)).toBeCloseTo(1, 6);
			expect(dot(right, down)).toBeCloseTo(0, 6);
			expect(dot(right, forward)).toBeCloseTo(0, 6);
			const determinant =
				right[0] * (down[1] * forward[2] - down[2] * forward[1]) -
				right[1] * (down[0] * forward[2] - down[2] * forward[0]) +
				right[2] * (down[0] * forward[1] - down[1] * forward[0]);
			expect(determinant).toBeCloseTo(1, 6);
			// Gravity always points to the bottom of the view.
			const gravity = { ceiling: [0, 0, 1], wall: [0, 1, 0], table: [0, 0, -1] }[mount];
			expect(dot(down, gravity)).toBeGreaterThan(0);
			expect(dot(right, gravity)).toBeCloseTo(0, 6);
		}
});

it("uma linha reta do chão continua reta na vista, em qualquer projeção", () => {
	// Points of a line on the floor, 1 m in front of a ceiling camera, drawn by the lens itself.
	for (const projection of ["equidistant", "equisolid", "stereographic"] as const) {
		const of = lens({ projection, angle: 185 });
		const view = look(0, -45, 80);
		const seen = [-0.6, 0, 0.6].map((x) => {
			const [right, down, forward] = axes(view, "ceiling");
			const ray = [x, -1, 1];
			const on = (axis: number[]) => axis.reduce((sum, value, i) => sum + value * ray[i], 0);
			const size = Math.tan((40 * Math.PI) / 180);
			const [u, v] = [on(right) / on(forward) / size, on(down) / on(forward) / size];
			const angle = Math.acos(ray[2] / Math.hypot(...ray));
			const spread = { equidistant: (a: number) => a, equisolid: (a: number) => Math.sin(a / 2), stereographic: (a: number) => Math.tan(a / 2) }[projection];
			const radius = spread(angle) / spread((92.5 * Math.PI) / 180) / 2;
			const flat = Math.hypot(ray[0], ray[1]);
			expectAt(sourceOf(u, v, 1, view, of, UPRIGHT), 0.5 + (ray[0] / flat) * radius, 0.5 + (ray[1] / flat) * radius);
			return v;
		});
		expect(seen[0]).toBeCloseTo(seen[1], 6);
		expect(seen[2]).toBeCloseTo(seen[1], 6);
	}
});

it("segue a posição da imagem escolhida para a câmera", () => {
	// Turned clockwise, what the user sees at the top is the left of the video.
	expectAt(middle(look(0, 0), lens(), { rotation: 90, mirrored: false }), 0, 0.5);
	expectAt(middle(look(90, 0), lens(), { rotation: 0, mirrored: true }), 0, 0.5);
});

it("fora do alcance da lente ou do quadro não há imagem", () => {
	expect(middle(look(0, 20), lens())).toBeNull();
	expect(middle(look(0, 0), lens({ ry: 0.8 }))).toBeNull();
});

it("a vista não sai do que a lente alcança", () => {
	expect(settleLook(look(190, 40, 500), lens())).toEqual({ pan: -170, tilt: 0, fov: 110 });
	expect(settleLook(look(0, 40), lens({ angle: 200 })).tilt).toBe(10);
	expect(settleLook(look(-500, -100, 1), lens({ mount: "wall" }))).toEqual({ pan: -90, tilt: -90, fov: 15 });
	expect(settleLook(look(0, -40), lens({ mount: "table" })).tilt).toBeCloseTo(0);
	for (const mount of ["ceiling", "wall", "table"] as const) {
		const of = lens({ mount });
		expect(settleLook(startLook(of), of)).toEqual(startLook(of));
	}
});

/** A lit ellipse over the dark background of a real camera, with the date written in a corner. */
function picture(width: number, height: number, x: number, y: number, rx: number, ry: number, background = 16) {
	const pixels = new Uint8ClampedArray(width * height * 4);
	for (let row = 0; row < height; row++)
		for (let column = 0; column < width; column++) {
			const inside = ((column + 0.5 - x) / rx) ** 2 + ((row + 0.5 - y) / ry) ** 2 <= 1;
			const date = row < 10 && column < width * 0.3 && column % 3 === 0;
			const value = inside ? 120 : date ? 255 : background + ((column * 7 + row * 3) % 5);
			pixels.fill(value, (row * width + column) * 4, (row * width + column) * 4 + 4);
		}
	return pixels;
}
function expectCircle(found: ReturnType<typeof findCircle>, x: number, y: number, rx: number, ry: number) {
	expect(found).not.toBeNull();
	for (const [value, wanted] of [[found?.x, x], [found?.y, y], [found?.rx, rx], [found?.ry, ry]])
		expect(Math.abs((value as number) - (wanted as number))).toBeLessThan(0.02);
}

it("encontra o círculo inteiro, fora do centro, achatado ou cortado", () => {
	expectCircle(findCircle(picture(320, 180, 170, 88, 80, 80), 320, 180), 170 / 320, 88 / 180, 0.25, 80 / 180);
	expectCircle(findCircle(picture(352, 288, 176, 144, 176, 144), 352, 288), 0.5, 0.5, 0.5, 0.5);
	// Cut at the top and at the bottom.
	expectCircle(findCircle(picture(320, 180, 160, 90, 110, 110), 320, 180), 0.5, 0.5, 110 / 320, 110 / 180);
	// Cut only at the bottom.
	expectCircle(findCircle(picture(320, 180, 160, 110, 100, 100), 320, 180), 0.5, 110 / 180, 100 / 320, 100 / 180);
});

it("não inventa um círculo em uma câmera comum ou às escuras", () => {
	expect(findCircle(new Uint8ClampedArray(320 * 180 * 4).fill(130), 320, 180)).toBeNull();
	expect(findCircle(new Uint8ClampedArray(320 * 180 * 4), 320, 180)).toBeNull();
});

it("guarda o ajuste e ignora o que não faz sentido", () => {
	const values = new Map<string, string>();
	const store = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
	expect(readFisheye("a", store)).toEqual({ on: false, lens: null });
	saveFisheye("a", { on: true, lens: lens() }, store);
	expect(readFisheye("a", store)).toEqual({ on: true, lens: lens() });
	saveFisheye("a", { on: true, lens: lens({ angle: 900 }) }, store);
	expect(readFisheye("a", store)).toEqual({ on: false, lens: null });
	values.set("fisheye:a", "{");
	expect(readFisheye("a", store)).toEqual({ on: false, lens: null });
});
