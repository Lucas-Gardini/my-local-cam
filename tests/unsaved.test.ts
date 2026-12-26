import { expect, it } from "vitest";
import { escapeAction, hasUnsaved, isChanged, markUnsaved } from "../src/renderer/src/lib/unsaved";

const field = { closest: () => ({}) };
const other = { closest: () => null };
it("Esc dentro de um campo só tira o foco", () => {
	expect(escapeAction({ focused: field, dialogOpen: false, handled: false })).toBe("blur");
});
it("Esc fora de um campo volta para Ao vivo", () => {
	expect(escapeAction({ focused: other, dialogOpen: false, handled: false })).toBe("leave");
	expect(escapeAction({ focused: null, dialogOpen: false, handled: false })).toBe("leave");
});
it("Esc com uma caixa aberta ou já tratado não faz mais nada", () => {
	expect(escapeAction({ focused: field, dialogOpen: true, handled: false })).toBe("none");
	expect(escapeAction({ focused: other, dialogOpen: false, handled: true })).toBe("none");
});
it("junta as alterações de vários formulários", () => {
	const first = markUnsaved();
	const second = markUnsaved();
	first();
	expect(hasUnsaved()).toBe(true);
	second();
	expect(hasUnsaved()).toBe(false);
});
it("campo ausente e campo vazio não são uma alteração", () => {
	const saved: { name: string; host?: string } = { name: "A" };
	expect(isChanged({ name: "A", host: "" }, saved)).toBe(false);
	expect(isChanged({ name: "B" }, saved)).toBe(true);
});
