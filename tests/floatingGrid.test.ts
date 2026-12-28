import { expect, it } from "vitest";
import { floatingColumns } from "../src/renderer/src/lib/floatingGrid";

it("escolhe as colunas que deixam as imagens maiores", () => {
	expect(floatingColumns(1, 384, 216)).toBe(1);
	expect(floatingColumns(2, 800, 225)).toBe(2);
	expect(floatingColumns(2, 384, 432)).toBe(1);
	expect(floatingColumns(3, 384, 216)).toBe(2);
	expect(floatingColumns(4, 384, 216)).toBe(2);
	expect(floatingColumns(4, 1600, 225)).toBe(4);
	expect(floatingColumns(4, 200, 450)).toBe(1);
});
