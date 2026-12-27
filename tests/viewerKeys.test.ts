import { describe, expect, it } from "vitest";
import { viewerAction } from "../src/renderer/src/lib/viewerKeys";

const press = (key: string, modifiers: Partial<Record<"ctrlKey" | "altKey" | "metaKey" | "repeat", boolean>> = {}) => ({
	key,
	ctrlKey: false,
	altKey: false,
	metaKey: false,
	repeat: false,
	...modifiers,
});
const screen = { cameras: ["a", "b", "c"], expanded: null as string | null, layouts: ["casa", "loja"], blocked: false };

describe("atalhos ao vivo", () => {
	it("o número amplia a câmera daquela posição", () => {
		expect(viewerAction(press("2"), screen)).toEqual({ camera: "b" });
		expect(viewerAction(press("9"), screen)).toBeNull();
		expect(viewerAction(press("0"), screen)).toBeNull();
	});

	it("com uma câmera ampliada, o número e as setas passam para outra", () => {
		const expanded = { ...screen, expanded: "c" };
		expect(viewerAction(press("1"), expanded)).toEqual({ camera: "a" });
		expect(viewerAction(press("ArrowLeft"), expanded)).toEqual({ camera: "b" });
		expect(viewerAction(press("ArrowRight"), expanded)).toEqual({ camera: "a" });
		expect(viewerAction(press("ArrowLeft"), { ...expanded, expanded: "a" })).toEqual({ camera: "c" });
	});

	it("as setas não fazem nada na grade nem com uma câmera só", () => {
		expect(viewerAction(press("ArrowRight"), screen)).toBeNull();
		expect(viewerAction(press("ArrowRight"), { ...screen, cameras: ["a"], expanded: "a" })).toBeNull();
	});

	it("Ctrl com número troca de layout", () => {
		expect(viewerAction(press("2", { ctrlKey: true }), screen)).toEqual({ layout: "loja" });
		expect(viewerAction(press("3", { ctrlKey: true }), screen)).toBeNull();
		expect(viewerAction(press("ArrowRight", { ctrlKey: true }), { ...screen, expanded: "a" })).toBeNull();
	});

	it("não age em campos, em diálogos, com a tecla presa ou com outros modificadores", () => {
		expect(viewerAction(press("1"), { ...screen, blocked: true })).toBeNull();
		expect(viewerAction(press("1", { repeat: true }), screen)).toBeNull();
		expect(viewerAction(press("1", { altKey: true }), screen)).toBeNull();
		expect(viewerAction(press("2", { ctrlKey: true, altKey: true }), screen)).toBeNull();
		expect(viewerAction(press("1", { metaKey: true }), screen)).toBeNull();
	});
});
