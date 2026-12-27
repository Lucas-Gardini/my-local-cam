import { expect, it } from "vitest";
import { readRotation, saveRotation } from "../src/renderer/src/lib/rotation";

function memory(value: string | null = null) {
	return {
		value,
		getItem() {
			return this.value;
		},
		setItem(_key: string, next: string) {
			this.value = next;
		},
	};
}

it("guarda o intervalo e os layouts fora da rotação", () => {
	const store = memory();
	saveRotation({ seconds: 30, skip: ["b"] }, store);
	expect(readRotation(store)).toEqual({ seconds: 30, skip: ["b"] });
});

it("volta desligada com dado ausente, estragado ou fora da lista", () => {
	const off = { seconds: 0, skip: [] };
	for (const value of [null, "{", "null", '{"seconds":1,"skip":[]}', '{"seconds":30,"skip":"b"}'])
		expect(readRotation(memory(value))).toEqual(off);
	const broken = {
		getItem() {
			throw new Error("sem acesso");
		},
		setItem() {
			throw new Error("sem acesso");
		},
	};
	expect(readRotation(broken)).toEqual(off);
	expect(() => saveRotation(off, broken)).not.toThrow();
});
