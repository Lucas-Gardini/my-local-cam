import { describe, expect, it, vi } from "vitest";
import { createUnlockAttempts, type FailedAttempts } from "../src/main/settings/unlockAttempts";

function setup(saved: FailedAttempts | undefined = undefined) {
	const state = { now: 1_000_000, saved };
	const check = vi.fn(async (password: string) => password === "certa");
	const create = () =>
		createUnlockAttempts({
			read: () => state.saved,
			write: (value) => {
				state.saved = value;
			},
			check,
			now: () => state.now,
		});
	return { state, check, create, attempts: create() };
}

describe("tentativas de senha", () => {
	it("aceita dois erros sem espera e faz esperar a partir do terceiro", async () => {
		const { attempts } = setup();
		expect(await attempts.verify("a")).toEqual({ ok: false, waitMs: 0 });
		expect(await attempts.verify("b")).toEqual({ ok: false, waitMs: 0 });
		expect(await attempts.verify("c")).toEqual({ ok: false, waitMs: 5_000 });
	});

	it("durante a espera nem confere a senha, mesmo a certa", async () => {
		const { state, check, attempts } = setup({ count: 3, until: 1_005_000 });
		state.now += 2_000;
		expect(await attempts.verify("certa")).toEqual({ ok: false, waitMs: 3_000 });
		expect(check).not.toHaveBeenCalled();
		expect(state.saved?.count).toBe(3);
	});

	it("aumenta a espera a cada erro, até 5 minutos", async () => {
		const { state, attempts } = setup();
		const waits: number[] = [];
		for (let i = 0; i < 9; i++) {
			const { waitMs } = await attempts.verify("errada");
			waits.push(waitMs / 1000);
			state.now += waitMs;
		}
		expect(waits).toEqual([0, 0, 5, 15, 30, 60, 300, 300, 300]);
	});

	it("a senha certa zera a contagem", async () => {
		const { state, attempts } = setup({ count: 4, until: 0 });
		expect(await attempts.verify("certa")).toEqual({ ok: true, waitMs: 0 });
		expect(state.saved).toBeUndefined();
	});

	it("fechar e abrir o app não encurta a espera", async () => {
		const { create, attempts } = setup({ count: 2, until: 0 });
		await attempts.verify("errada");
		expect(create().waitMs()).toBe(5_000);
	});

	it("relógio atrasado não prende ninguém além da espera normal", () => {
		const { attempts } = setup({ count: 3, until: 999_000_000 });
		expect(attempts.waitMs()).toBe(5_000);
	});

	it("tentativas simultâneas são conferidas uma por vez", async () => {
		const { check, attempts } = setup();
		const results = await Promise.all(["a", "b", "c", "d", "certa"].map((p) => attempts.verify(p)));
		expect(check).toHaveBeenCalledTimes(3);
		expect(results.at(-1)).toEqual({ ok: false, waitMs: 5_000 });
	});

	it("um erro interno na conferência não impede a próxima", async () => {
		const { check, attempts } = setup();
		check.mockRejectedValueOnce(new Error("falha"));
		await expect(attempts.verify("a")).rejects.toThrow("falha");
		expect(await attempts.verify("certa")).toEqual({ ok: true, waitMs: 0 });
	});
});
