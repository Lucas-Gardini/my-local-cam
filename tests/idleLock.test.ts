import { expect, it } from "vitest";
import { shouldLockIdle } from "../src/main/idleLock";

const idle = { idleMinutes: 5, hasPassword: true, idleSeconds: 300, watching: false };

it("bloqueia ao completar o tempo sem uso", () => {
	expect(shouldLockIdle(idle)).toBe(true);
	expect(shouldLockIdle({ ...idle, idleSeconds: 299 })).toBe(false);
});

it("não bloqueia enquanto alguém está assistindo, mesmo sem mexer no computador", () => {
	expect(shouldLockIdle({ ...idle, idleSeconds: 9999, watching: true })).toBe(false);
});

it("não bloqueia sem tempo definido ou sem senha", () => {
	expect(shouldLockIdle({ ...idle, idleMinutes: 0 })).toBe(false);
	expect(shouldLockIdle({ ...idle, idleMinutes: undefined })).toBe(false);
	expect(shouldLockIdle({ ...idle, hasPassword: false })).toBe(false);
});
