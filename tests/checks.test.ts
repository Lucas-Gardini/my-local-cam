import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type ChecksState, createChecks, VALID_FOR } from "../src/renderer/src/lib/checks";

const camera = (id: string, enabled = true) => ({ id, enabled, lowStreamName: `${id}_low`, highStreamName: `${id}_high` });
type Answer = { ok: boolean; message: string; refused?: string[] };

function setup(answers: Record<string, Answer> = {}) {
	const asked: string[] = [];
	const held = new Set<string>();
	let state: ChecksState = { results: {}, checking: false, failed: false };
	const waiting: (() => void)[] = [];
	let slow = false;
	const checks = createChecks({
		async check(id) {
			asked.push(id);
			if (slow) await new Promise<void>((resolve) => waiting.push(resolve));
			if (id === "gone") throw new Error("não encontrada");
			return answers[id] ?? { ok: true, message: "" };
		},
		guard: ({ id }) => ({
			remaining: () => (held.has(id) ? 1000 : 0),
			refused: () => void held.add(id),
			clear: () => void held.delete(id),
		}),
		onChange: (next) => {
			state = next;
		},
	});
	return { checks, asked, held, state: () => state, slow: () => { slow = true; }, answer: () => waiting.shift()?.() };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("verifica uma vez e reaproveita o resultado por cinco minutos", async () => {
	const { checks, asked, state } = setup();
	checks.cameras([camera("a"), camera("b"), camera("paused", false)]);
	await checks.run(false);
	expect(asked).toEqual(["a", "b"]);
	expect(state().checking).toBe(false);
	await checks.run(false);
	expect(asked).toHaveLength(2);
	await checks.run(true);
	expect(asked).toEqual(["a", "b", "a", "b"]);
	vi.advanceTimersByTime(VALID_FOR);
	expect(state().results).toEqual({});
	await checks.run(false);
	expect(asked).toHaveLength(6);
});

it("verifica de novo uma câmera cujo endereço mudou", async () => {
	const { checks, asked } = setup();
	checks.cameras([camera("a"), camera("b")]);
	await checks.run(false);
	checks.cameras([{ ...camera("a"), lowStreamName: "a_new" }, camera("b")]);
	await checks.run(false);
	expect(asked).toEqual(["a", "b", "a"]);
});

it("uma senha recusada vale para todos os canais do aparelho e não se repete sozinha", async () => {
	const { checks, asked, held, state } = setup({ a: { ok: false, message: "recusada", refused: ["a", "b"] } });
	checks.cameras([camera("a"), camera("b"), camera("c")]);
	await checks.run(false);
	expect(asked).toEqual(["a", "c"]);
	expect([...held]).toEqual(["a", "b"]);
	expect(state().results.b).toMatchObject({ ok: false, message: "recusada", stream: "b_low" });
	vi.advanceTimersByTime(VALID_FOR);
	await checks.run(false);
	expect(asked).toEqual(["a", "c", "c"]);
	// By hand, one attempt, and still only one for the device.
	await checks.run(true);
	expect(asked).toEqual(["a", "c", "c", "a", "c"]);
});

it("sair interrompe o que falta, guarda o que já veio e continua dali", async () => {
	const { checks, asked, state, slow, answer } = setup();
	slow();
	checks.cameras([camera("a"), camera("b")]);
	const first = checks.run(false);
	await vi.waitFor(() => expect(asked).toEqual(["a"]));
	checks.stop();
	expect(state().checking).toBe(false);
	// Back before the first answer: never two at the same time.
	const second = checks.run(false);
	await Promise.resolve();
	expect(asked).toEqual(["a"]);
	answer();
	await first;
	await vi.waitFor(() => expect(asked).toEqual(["a", "b"]));
	answer();
	await second;
	expect(Object.keys(state().results)).toEqual(["a", "b"]);
});

it("uma câmera removida no meio não interrompe as outras, mas uma falha do serviço sim", async () => {
	const { checks, asked, state } = setup();
	checks.cameras([camera("gone"), camera("b")]);
	await checks.run(false);
	expect(state()).toMatchObject({ failed: true, checking: false });
	expect(asked).toEqual(["gone"]);

	const other = setup();
	other.slow();
	other.checks.cameras([camera("gone"), camera("b")]);
	const run = other.checks.run(false);
	await vi.waitFor(() => expect(other.asked).toEqual(["gone"]));
	other.checks.cameras([camera("b")]);
	other.answer();
	await vi.waitFor(() => expect(other.asked).toEqual(["gone", "b"]));
	other.answer();
	await run;
	expect(other.state().failed).toBe(false);
});
