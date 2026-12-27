import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	chooseQuality,
	getPlayerDiagnostics,
	reconnectAll,
	releaseAudio,
	retryOffline,
	type StreamEvents,
	startPlayer,
	toggleAudio,
} from "../src/renderer/src/lib/player";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

function setup() {
	const sessions: StreamEvents[] = [];
	let active = 0;
	const player = startPlayer(
		(events) => {
			sessions.push(events);
			active++;
			return () => {
				active--;
			};
		},
		() => {},
	);
	return { ...player, sessions, active: () => active };
}

it("abandona a geração congelada após 15 s e ignora eventos tardios", () => {
	const p = setup();
	const first = p.sessions[0];
	first.frame("800×600");
	vi.advanceTimersByTime(14000);
	first.frame("800×600");
	vi.advanceTimersByTime(14999);
	expect(getPlayerDiagnostics()[0].status).toBe("online");
	vi.advanceTimersByTime(1);
	expect(p.sessions).toHaveLength(2);
	expect(p.active()).toBe(1);
	first.frame("800×600");
	first.lost();
	expect(getPlayerDiagnostics()[0]).toMatchObject({
		status: "stalled",
		resolution: null,
	});
	p.sessions[1].frame("960×720");
	expect(getPlayerDiagnostics()[0]).toMatchObject({
		status: "online",
		resolution: "960×720",
	});
	p.dispose();
	first.frame(null);
	vi.advanceTimersByTime(60000);
	expect(getPlayerDiagnostics()).toEqual([]);
	expect(p.active()).toBe(0);
	expect(vi.getTimerCount()).toBe(0);
});

it("suspende apenas após 5 s e não conta tempo oculto como falha", () => {
	const p = setup();
	vi.advanceTimersByTime(12000);
	p.visible(false);
	vi.advanceTimersByTime(4999);
	expect(p.active()).toBe(1);
	p.visible(false);
	vi.advanceTimersByTime(1);
	expect(p.active()).toBe(0);
	vi.advanceTimersByTime(30000);
	p.visible(true);
	p.visible(true);
	expect(p.active()).toBe(1);
	expect(getPlayerDiagnostics()[0].attempts).toBe(0);
	p.dispose();
});

it("reconecta só indisponíveis e cancela tentativa pendente ao sair", () => {
	const p = setup();
	const other = setup();
	for (let i = 0; i < 3; i++) {
		p.sessions[i].lost();
		p.sessions[i].lost();
		other.sessions[0].frame(null);
		if (i < 2) {
			vi.advanceTimersByTime(7500);
			other.sessions[0].frame(null);
			vi.advanceTimersByTime(7500);
		}
	}
	expect(getPlayerDiagnostics()[0]).toMatchObject({
		status: "offline",
		attempts: 3,
	});
	expect(retryOffline()).toBe(1);
	expect(other.sessions).toHaveLength(1);
	expect(p.sessions).toHaveLength(4);
	p.sessions[3].lost();
	p.dispose();
	other.dispose();
	expect(vi.getTimerCount()).toBe(0);
});

it("recupera a câmera que nunca exibiu quadros em 15 s", () => {
	const p = setup();
	vi.advanceTimersByTime(15000);
	expect(p.sessions).toHaveLength(2);
	p.dispose();
});

it("ao voltar da suspensão reconecta na hora e insiste enquanto a rede sobe", () => {
	const p = setup();
	p.sessions[0].frame("1×1");
	reconnectAll();
	expect(p.sessions).toHaveLength(2);
	expect(p.active()).toBe(1);
	for (let i = 1; i <= 5; i++) {
		p.sessions[i].lost("unavailable");
		expect(getPlayerDiagnostics()[0].status).toBe("reconnecting");
		vi.advanceTimersByTime(3000);
		expect(p.sessions).toHaveLength(i + 2);
	}
	vi.advanceTimersByTime(14_000);
	p.sessions[6].frame("1×1");
	vi.advanceTimersByTime(5000);
	// The network had its time: back to the normal pace.
	p.sessions[6].lost("unavailable");
	vi.advanceTimersByTime(14_000);
	expect(p.sessions).toHaveLength(7);
	p.dispose();
});

it("ao voltar da suspensão não abre vídeo escondido, só quando ele aparece", () => {
	const p = setup();
	p.visible(false);
	reconnectAll();
	expect(p.sessions).toHaveLength(1);
	expect(p.active()).toBe(0);
	p.visible(true);
	expect(p.sessions).toHaveLength(2);
	p.dispose();
	expect(vi.getTimerCount()).toBe(0);
});

it("respeita preferência manual e restaura qualidade da grade", () => {
	expect(chooseQuality("high", true, false)).toBe("low");
	expect(chooseQuality("low", true, true)).toBe("high");
	expect(chooseQuality("low", false, true)).toBe("low");
	expect(chooseQuality("low", true, false, "high")).toBe("high");
	// A small tile goes to SD, except by choice or expanded.
	expect(chooseQuality("high", false, false, undefined, true)).toBe("low");
	expect(chooseQuality("high", false, false, "high", true)).toBe("high");
	expect(chooseQuality("high", false, true, undefined, true)).toBe("high");
	expect(chooseQuality("high", true, true, undefined, true)).toBe("high");
});

it("silencia o player anterior ao mudar áudio e ao sair", () => {
	const a = { muted: true },
		b = { muted: true };
	toggleAudio(a);
	expect(a.muted).toBe(false);
	toggleAudio(b);
	expect(a.muted).toBe(true);
	releaseAudio(a);
	expect(b.muted).toBe(false);
	releaseAudio(b);
	expect(b.muted).toBe(true);
});

it.each([4, 9, 16, 25])(
	"mantém %i sessões simuladas por 72 h virtuais, isolando quedas",
	(count) => {
		const grid = Array.from({ length: count }, setup);
		for (let step = 0; step < 72 * 360; step++) {
			for (const p of grid) p.sessions.at(-1)!.frame("640×360");
			if (step % 360 === 0) grid[0].sessions.at(-1)!.lost();
			vi.advanceTimersByTime(10000);
		}
		expect(
			grid.slice(1).every((p) => p.sessions.length === 1 && p.active() === 1),
		).toBe(true);
		expect(grid[0].sessions.length).toBe(73);
		for (const p of grid) p.dispose();
		expect(getPlayerDiagnostics()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	},
	30000,
);
