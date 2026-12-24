import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createOutage, formatElapsed, outageFor } from "../src/renderer/src/lib/outage";
import { type PlayerState, type StreamEvents, startPlayer } from "../src/renderer/src/lib/player";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

function open(outage = createOutage()) {
	const sessions: StreamEvents[] = [];
	let state: PlayerState | undefined;
	const player = startPlayer(
		(events) => {
			sessions.push(events);
			return () => {};
		},
		(next) => {
			state = next;
		},
		outage,
	);
	return {
		...player,
		outage,
		frame: () => sessions.at(-1)!.frame("640×360"),
		downFor: () => performance.now() - state!.downSince!,
		status: () => state!.status,
	};
}

it.each([
	[-5, "0 s"],
	[45_999, "45 s"],
	[134_000, "2 min e 14 s"],
	[120_000, "2 min"],
	[3_900_000, "1 h e 5 min"],
	[183_600_000, "2 d e 3 h"],
])("formata %i ms como %s", (ms, text) => {
	expect(formatElapsed(ms)).toBe(text);
});

it("conta desde o último quadro, não desde o aviso", () => {
	const p = open();
	p.frame();
	vi.advanceTimersByTime(5000);
	p.frame();
	vi.advanceTimersByTime(45_000);
	expect(p.status()).toBe("offline");
	expect(p.downFor()).toBe(45_000);
	p.dispose();
});

it("conta desde a primeira tentativa se a câmera nunca abriu", () => {
	const p = open();
	vi.advanceTimersByTime(45_000);
	expect(p.status()).toBe("offline");
	expect(p.downFor()).toBe(45_000);
	p.dispose();
});

it("tentar novamente sem sucesso não zera a contagem, um quadro zera", () => {
	const first = open();
	vi.advanceTimersByTime(45_000);
	first.dispose();
	const second = open(first.outage);
	vi.advanceTimersByTime(45_000);
	expect(second.downFor()).toBe(90_000);
	second.frame();
	vi.advanceTimersByTime(45_000);
	expect(second.downFor()).toBe(45_000);
	second.dispose();
});

it("não conta o período suspenso de uma câmera que funcionava", () => {
	const p = open();
	p.frame();
	p.visible(false);
	vi.advanceTimersByTime(600_000);
	expect(p.status()).toBe("idle");
	p.visible(true);
	vi.advanceTimersByTime(45_000);
	expect(p.downFor()).toBe(45_000);
	p.dispose();
});

it("mantém a contagem de uma câmera que já estava fora ao suspender", () => {
	const p = open();
	vi.advanceTimersByTime(45_000);
	p.visible(false);
	vi.advanceTimersByTime(60_000);
	p.visible(true);
	vi.advanceTimersByTime(45_000);
	expect(p.downFor()).toBe(150_000);
	p.dispose();
});

it("não conta o tempo com a tela fechada se a câmera funcionava", () => {
	const first = open();
	first.frame();
	first.dispose();
	vi.advanceTimersByTime(600_000);
	const second = open(first.outage);
	vi.advanceTimersByTime(45_000);
	expect(second.downFor()).toBe(45_000);
	second.dispose();
});

it("guarda um registro por câmera", () => {
	expect(outageFor("a")).toBe(outageFor("a"));
	expect(outageFor("a")).not.toBe(outageFor("b"));
});
