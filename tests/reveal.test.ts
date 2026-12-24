import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createReveal } from "../src/renderer/src/lib/reveal";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

function setup(autoHide: boolean) {
	const state = { visible: false, autoHide };
	const reveal = createReveal(
		(visible) => {
			state.visible = visible;
		},
		() => state.autoHide,
	);
	return { state, reveal };
}

it("mostra ao passar o mouse e esconde ao sair", () => {
	const { state, reveal } = setup(false);
	reveal.pointer(true);
	expect(state.visible).toBe(true);
	reveal.pointer(false);
	expect(state.visible).toBe(false);
});

it("mostra também ao navegar pelo teclado", () => {
	const { state, reveal } = setup(false);
	reveal.focus(true);
	reveal.pointer(true);
	reveal.pointer(false);
	expect(state.visible).toBe(true);
	reveal.focus(false);
	expect(state.visible).toBe(false);
});

it("na grade, continua visível com o mouse parado", () => {
	const { state, reveal } = setup(false);
	reveal.pointer(true);
	vi.advanceTimersByTime(60_000);
	expect(state.visible).toBe(true);
	reveal.dispose();
});

it("ampliada, esconde após 3 s parado e volta ao mover", () => {
	const { state, reveal } = setup(true);
	reveal.pointer(true);
	vi.advanceTimersByTime(2000);
	reveal.pointer(true);
	vi.advanceTimersByTime(2999);
	expect(state.visible).toBe(true);
	vi.advanceTimersByTime(1);
	expect(state.visible).toBe(false);
	reveal.pointer(true);
	expect(state.visible).toBe(true);
	reveal.dispose();
	expect(vi.getTimerCount()).toBe(0);
});

it("ao entrar em tela cheia com o mouse parado, também esconde", () => {
	const { state, reveal } = setup(false);
	reveal.pointer(true);
	vi.advanceTimersByTime(10_000);
	state.autoHide = true;
	reveal.wake();
	vi.advanceTimersByTime(3000);
	expect(state.visible).toBe(false);
	reveal.dispose();
});

it("mantém os controles enquanto o PTZ estiver aberto", () => {
	const { state, reveal } = setup(true);
	reveal.pointer(true);
	reveal.hold(true);
	reveal.pointer(false);
	vi.advanceTimersByTime(10_000);
	expect(state.visible).toBe(true);
	reveal.hold(false);
	expect(state.visible).toBe(false);
	reveal.dispose();
});

it("ao tocar na tela, mostra por 3 s mesmo na grade", () => {
	const { state, reveal } = setup(false);
	reveal.pointer(true, true);
	reveal.pointer(false, true);
	vi.advanceTimersByTime(2999);
	expect(state.visible).toBe(true);
	vi.advanceTimersByTime(1);
	expect(state.visible).toBe(false);
	reveal.dispose();
});
