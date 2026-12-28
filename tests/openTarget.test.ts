import { describe, expect, it } from "vitest";
import { layoutTasks, readTarget, resolveTarget } from "../src/main/opening/target";

describe("comando", () => {
	it("lê layout, câmera e tela cheia, com espaço ou =", () => {
		expect(readTarget(["app.exe", "--layout", "Entrada"])).toEqual({ layout: "Entrada", fullscreen: false });
		expect(readTarget(["app.exe", "--camera=Portão da rua", "--tela-cheia"])).toEqual({
			camera: "Portão da rua",
			fullscreen: true,
		});
		expect(readTarget(["app.exe", "--tela-cheia"])).toEqual({ fullscreen: true });
	});

	it("ignora o que não conhece e o que veio sem nome", () => {
		expect(readTarget(["app.exe", ".", "--hidden", "Entrada"])).toBeNull();
		expect(readTarget(["app.exe", "--layout"])).toBeNull();
		expect(readTarget(["app.exe", "--layout", "--tela-cheia"])).toEqual({ fullscreen: true });
		expect(readTarget(["app.exe", "--camera", "  "])).toBeNull();
		expect(readTarget(["app.exe", "--camera", "x".repeat(2000)])).toBeNull();
	});
});

describe("destino", () => {
	const layouts = [
		{ id: "1", name: "Entrada" },
		{ id: "2", name: "entrada" },
		{ id: "3", name: "Fundos" },
	];
	const cameras = [
		{ id: "a", name: "Portão", enabled: true },
		{ id: "b", name: "Garagem", enabled: false },
	];
	const resolve = (target: Parameters<typeof resolveTarget>[0]) => resolveTarget(target, layouts, cameras);

	it("prefere o nome exato e aceita maiúsculas e espaços diferentes", () => {
		expect(resolve({ layout: "entrada", fullscreen: false })).toEqual({ layoutId: "2", problems: [] });
		expect(resolve({ layout: " FUNDOS ", fullscreen: false })).toEqual({ layoutId: "3", problems: [] });
		expect(resolve({ layout: "3", fullscreen: false })).toEqual({ layoutId: "3", problems: [] });
	});

	it("avisa do que não existe e abre o resto", () => {
		expect(resolve({ layout: "Sítio", camera: "portão", fullscreen: false })).toEqual({
			cameraId: "a",
			problems: ["Não há um layout chamado “Sítio”."],
		});
		expect(resolve({ camera: "Rua", fullscreen: false })).toEqual({
			problems: ["Não há uma câmera chamada “Rua”."],
		});
	});

	it("não abre uma câmera pausada", () => {
		expect(resolve({ camera: "Garagem", fullscreen: false })).toEqual({
			problems: ["A câmera “Garagem” está pausada."],
		});
	});
});

it("a lista da barra de tarefas leva o id, sem nomes na linha de comando", () => {
	expect(layoutTasks([{ id: "1-2", name: 'Casa "nova"' }], "C:\\app.exe", [])).toEqual([
		expect.objectContaining({ title: 'Casa "nova"', program: "C:\\app.exe", args: "--layout=1-2" }),
	]);
	expect(layoutTasks([{ id: "1 --no-sandbox", name: "A" }], "app.exe", [])).toEqual([]);
	expect(layoutTasks([{ id: "1", name: "A" }], "electron.exe", ["C:\\meu app"])[0].args).toBe(
		'"C:\\meu app" --layout=1',
	);
});
