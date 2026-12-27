import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRecovery } from "../src/main/recovery";
import { createResume } from "../src/main/resume";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

function setup() {
	const calls = { reload: 0, giveUp: 0, kill: 0 };
	const recovery = createRecovery({
		reload: () => void calls.reload++,
		giveUp: () => void calls.giveUp++,
		kill: () => void calls.kill++,
	});
	return { recovery, calls };
}

it("recarrega a interface que caiu", () => {
	const { recovery, calls } = setup();
	recovery.gone("crashed");
	vi.advanceTimersByTime(1000);
	expect(calls).toMatchObject({ reload: 1, giveUp: 0 });
});

it("não recarrega a interface encerrada de propósito", () => {
	const { recovery, calls } = setup();
	recovery.gone("clean-exit");
	vi.advanceTimersByTime(60_000);
	expect(calls.reload).toBe(0);
});

it("desiste depois de cinco quedas seguidas e volta a tentar a pedido", () => {
	const { recovery, calls } = setup();
	for (let i = 0; i < 5; i++) {
		recovery.gone("crashed");
		vi.advanceTimersByTime(30_000);
	}
	expect(calls).toMatchObject({ reload: 5, giveUp: 0 });
	recovery.gone("crashed");
	vi.advanceTimersByTime(60_000);
	expect(calls).toMatchObject({ reload: 5, giveUp: 1 });
	recovery.retry();
	expect(calls.reload).toBe(6);
	recovery.gone("oom");
	vi.advanceTimersByTime(1000);
	expect(calls).toMatchObject({ reload: 7, giveUp: 1 });
});

it("quedas raras não gastam o limite", () => {
	const { recovery, calls } = setup();
	for (let i = 0; i < 20; i++) {
		recovery.gone("crashed");
		vi.advanceTimersByTime(15 * 60_000);
	}
	expect(calls).toMatchObject({ reload: 20, giveUp: 0 });
});

it("encerra a interface travada, mas não a que voltou a responder", () => {
	const { recovery, calls } = setup();
	recovery.unresponsive();
	vi.advanceTimersByTime(5000);
	recovery.responsive();
	vi.advanceTimersByTime(60_000);
	expect(calls.kill).toBe(0);
	recovery.unresponsive();
	recovery.unresponsive();
	vi.advanceTimersByTime(60_000);
	expect(calls.kill).toBe(1);
});

it("para tudo quando a janela fecha", () => {
	const { recovery, calls } = setup();
	recovery.unresponsive();
	recovery.gone("crashed");
	recovery.dispose();
	vi.advanceTimersByTime(60_000);
	expect(calls).toEqual({ reload: 0, giveUp: 0, kill: 0 });
	expect(vi.getTimerCount()).toBe(0);
});

function computer({ locked = false, idle = false, fails = false } = {}) {
	const log: string[] = [];
	const resume = createResume({
		lockIfIdle: () => {
			log.push("idle?");
			if (idle) locked = true;
		},
		isLocked: () => locked,
		restartBridge: async () => {
			log.push("restart");
			await new Promise((resolve) => setTimeout(resolve, 500));
			if (fails) throw new Error("x");
		},
		reconnect: () => void log.push("reconnect"),
	});
	return { log, resume };
}

it("ao voltar da suspensão, reinicia o go2rtc antes de reconectar, uma vez só", async () => {
	const { log, resume } = computer();
	void resume();
	void resume(); // Windows may announce the same return twice
	await vi.advanceTimersByTimeAsync(400);
	expect(log).toEqual(["idle?", "restart"]);
	await vi.advanceTimersByTimeAsync(200);
	expect(log).toEqual(["idle?", "restart", "reconnect"]);
	void resume();
	await vi.advanceTimersByTimeAsync(600);
	expect(log).toHaveLength(6);
});

it("reconecta mesmo se o go2rtc demorar a voltar", async () => {
	const { log, resume } = computer({ fails: true });
	void resume();
	await vi.advanceTimersByTimeAsync(600);
	expect(log.at(-1)).toBe("reconnect");
});

it.each([{ locked: true }, { idle: true }])("com o app bloqueado não abre nada: %o", async (state) => {
	const { log, resume } = computer(state);
	void resume();
	await vi.advanceTimersByTimeAsync(600);
	expect(log).toEqual(["idle?"]);
});
