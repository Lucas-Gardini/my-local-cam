import { expect, it } from "vitest";
import { matchesSearch, moveItem, SEARCH_FROM } from "../src/renderer/src/lib/cameraOrder";

it("move para antes e para depois, sem perder ninguém", () => {
	expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
	expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
});

it("não passa das pontas da lista", () => {
	const list = ["a", "b"];
	expect(moveItem(list, 0, -1)).toBe(list);
	expect(moveItem(list, 1, 2)).toBe(list);
	expect(moveItem(list, 1, 1)).toBe(list);
	expect(moveItem(list, -1, 0)).toBe(list);
});

it("procura sem ligar para acento, maiúscula ou ordem das palavras", () => {
	expect(matchesSearch("Portão da Garagem", "portao")).toBe(true);
	expect(matchesSearch("Portão da Garagem", "GARAGEM port")).toBe(true);
	expect(matchesSearch("Portão da Garagem", "  ")).toBe(true);
	expect(matchesSearch("Portão da Garagem", "sala")).toBe(false);
	expect(SEARCH_FROM).toBeGreaterThan(5);
});
