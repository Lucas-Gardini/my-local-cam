import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPasswordGuard, forgetRefusal } from "../src/renderer/src/lib/passwordGuard";
import { getPlayerDiagnostics, reconnectAll, retryOffline, type StreamEvents, startPlayer } from "../src/renderer/src/lib/player";

const MINUTE = 60_000;
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

function storage() {
	const data = new Map<string, string>();
	return {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key),
	};
}

/** A camera that answers every attempt the same way until told otherwise. */
function camera(store = storage(), streams = "a_low a_high") {
	const attempts: StreamEvents[] = [];
	let answer: (events: StreamEvents) => void = (events) => events.lost("authentication");
	const open = () =>
		startPlayer(
			(events) => {
				attempts.push(events);
				queueMicrotask(() => answer(events));
				return () => {};
			},
			() => {},
			undefined,
			createPasswordGuard("cam", streams, store),
		);
	return {
		open,
		store,
		attempts,
		answers(next: typeof answer) {
			answer = next;
		},
	};
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("mostra a senha recusada já na primeira resposta", async () => {
	const player = camera().open();
	await pass(0);
	expect(getPlayerDiagnostics()[0]).toMatchObject({ status: "offline", reason: "authentication" });
	player.dispose();
	expect(vi.getTimerCount()).toBe(0);
});

it("espaça as tentativas com senha recusada", async () => {
	const cam = camera();
	const player = cam.open();
	await pass(29 * MINUTE);
	expect(cam.attempts).toHaveLength(1);
	await pass(2 * MINUTE);
	expect(cam.attempts).toHaveLength(2);
	await pass(28 * MINUTE);
	expect(cam.attempts).toHaveLength(2);
	player.dispose();
});

it("não testa a senha de novo ao trocar de tela ou de janela", async () => {
	const cam = camera();
	const first = cam.open();
	await pass(0);
	first.dispose();
	const second = cam.open();
	const floating = camera(cam.store);
	const other = floating.open();
	await pass(30_000);
	expect(cam.attempts).toHaveLength(1);
	expect(floating.attempts).toHaveLength(0);
	expect(getPlayerDiagnostics()).toMatchObject([
		{ status: "offline", reason: "authentication" },
		{ status: "offline", reason: "authentication" },
	]);
	second.dispose();
	other.dispose();
});

it("só uma janela testa a senha quando chega a hora", async () => {
	const cam = camera();
	const main = cam.open();
	await pass(0);
	const floating = camera(cam.store);
	const other = floating.open();
	await pass(31 * MINUTE);
	expect(cam.attempts.length + floating.attempts.length).toBe(2);
	main.dispose();
	other.dispose();
});

it("tenta na hora com a senha nova, a pedido ou depois de voltar", async () => {
	const cam = camera();
	const old = cam.open();
	await pass(0);
	old.dispose();
	const edited = camera(cam.store, "b_low b_high");
	const player = edited.open();
	await pass(0);
	expect(edited.attempts).toHaveLength(1);
	expect(retryOffline()).toBe(1);
	expect(edited.attempts).toHaveLength(2);
	player.dispose();

	forgetRefusal("cam", cam.store);
	edited.answers((events) => events.frame("1×1"));
	const back = edited.open();
	await pass(0);
	expect(edited.attempts).toHaveLength(3);
	expect(getPlayerDiagnostics()[0]).toMatchObject({ status: "online", reason: null });
	expect(cam.store.getItem("refused:cam")).toBeNull();
	back.dispose();
});

it("mantém o ritmo normal para câmera que não responde", async () => {
	const cam = camera();
	cam.answers((events) => events.lost("unavailable"));
	const player = cam.open();
	await pass(46_000);
	expect(cam.attempts).toHaveLength(4);
	expect(getPlayerDiagnostics()[0]).toMatchObject({ status: "offline", reason: "unavailable" });
	player.dispose();
});

it("mostra o formato não aceito sem esperar três tentativas", async () => {
	const cam = camera();
	cam.answers((events) => events.lost("unsupported-codec"));
	const player = cam.open();
	await pass(59_000);
	expect(cam.attempts).toHaveLength(1);
	expect(getPlayerDiagnostics()[0]).toMatchObject({ status: "offline", reason: "unsupported-codec" });
	await pass(1000);
	expect(cam.attempts).toHaveLength(2);
	player.dispose();
});

it("apaga a marca da senha antiga quando a nova funciona", async () => {
	const cam = camera();
	const old = cam.open();
	await pass(0);
	old.dispose();
	const edited = camera(cam.store, "b_low b_high");
	edited.answers((events) => events.frame("1×1"));
	const player = edited.open();
	await pass(0);
	expect(cam.store.getItem("refused:cam")).toBeNull();
	player.dispose();
});

it("voltar da suspensão não testa de novo a senha recusada", async () => {
	const cam = camera();
	const player = cam.open();
	await pass(0);
	reconnectAll();
	await pass(MINUTE);
	expect(cam.attempts).toHaveLength(1);
	expect(getPlayerDiagnostics()[0]).toMatchObject({ status: "offline", reason: "authentication" });
	player.dispose();
});
