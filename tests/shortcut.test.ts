import { describe, expect, it } from "vitest";
import { formatShortcut, isShortcut, shortcutFromKey } from "../src/shared/shortcut";

const key = (code: string, modifiers = "") => ({
	code,
	ctrlKey: modifiers.includes("c"),
	altKey: modifiers.includes("a"),
	shiftKey: modifiers.includes("s"),
	metaKey: modifiers.includes("m"),
});

describe("shortcutFromKey", () => {
	it("usa a posição física da tecla e uma ordem fixa de modificadores", () => {
		expect(shortcutFromKey(key("KeyC", "sac"))).toBe("Control+Alt+Shift+C");
		expect(shortcutFromKey(key("Digit1", "cs"))).toBe("Control+Shift+1");
		expect(shortcutFromKey(key("F8", "c"))).toBe("Control+F8");
		expect(shortcutFromKey(key("ArrowUp", "ca"))).toBe("Control+Alt+Up");
	});

	it("espera enquanto só há modificadores", () => {
		expect(shortcutFromKey(key("ControlLeft", "c"))).toBeNull();
	});

	it("recusa combinações que atrapalhariam digitar, copiar ou usar o Windows", () => {
		expect(shortcutFromKey(key("KeyC"))).toBeNull();
		expect(shortcutFromKey(key("KeyC", "c"))).toBeNull();
		expect(shortcutFromKey(key("KeyC", "s"))).toBeNull();
		expect(shortcutFromKey(key("F5"))).toBeNull();
		expect(shortcutFromKey(key("F10", "s"))).toBeNull();
		expect(shortcutFromKey(key("F4", "a"))).toBeNull();
		expect(shortcutFromKey(key("KeyC", "csm"))).toBeNull();
	});
});

it("valida o que chega pelo IPC com as mesmas regras", () => {
	expect(isShortcut("Control+Shift+F8")).toBe(true);
	for (const bad of ["Control+C", "F8", "Alt+F4", "Shift+Control+F8", "Control+Shift+Banana", "Control+Shift+", ""])
		expect(isShortcut(bad), bad).toBe(false);
});

it("mostra o atalho com os nomes das teclas em português", () => {
	expect(formatShortcut("Control+Shift+F8")).toBe("Ctrl + Shift + F8");
	expect(formatShortcut("Control+Alt+Up")).toBe("Ctrl + Alt + ↑");
});
