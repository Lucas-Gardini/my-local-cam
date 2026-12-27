import { expect, it } from "vitest";
import { cameraSignal, countSignals, trackStatus } from "../src/renderer/src/lib/cameraSignal";
import type { PlayerState } from "../src/renderer/src/lib/player";

const state = (status: PlayerState["status"]): PlayerState => ({
	status,
	attempts: 0,
	resolution: null,
	lastFailure: null,
	reason: null,
	downSince: null,
});

it("esquece o status quando o vídeo fecha", () => {
	const open = trackStatus({}, "a", state("online"));
	expect(cameraSignal(open.a)).toBe("online");
	const closed = trackStatus(open, "a", null);
	expect(closed).toEqual({});
	expect(cameraSignal(closed.a)).toBe("unverified");
});
it("não gera atualização quando nada mudou", () => {
	const open = trackStatus({}, "a", state("online"));
	expect(trackStatus(open, "a", state("online"))).toBe(open);
	expect(trackStatus(open, "b", null)).toBe(open);
});
it("separa falha de câmera não verificada", () => {
	expect(cameraSignal(undefined)).toBe("unverified");
	expect(cameraSignal(state("idle"))).toBe("unverified");
	expect(cameraSignal(state("offline"))).toBe("offline");
	expect(cameraSignal(state("stalled"))).toBe("offline");
	expect(cameraSignal(state("connecting"))).toBe("connecting");
	expect(cameraSignal(state("reconnecting"))).toBe("connecting");
});
it("usa a verificação só sem vídeo aberto", () => {
	const ok = { ok: true, message: "conectada" };
	const failed = { ok: false, message: "indisponível" };
	expect(cameraSignal(undefined, ok)).toBe("online");
	expect(cameraSignal(state("idle"), failed)).toBe("offline");
	expect(cameraSignal(state("offline"), ok)).toBe("offline");
	expect(cameraSignal(state("online"), failed)).toBe("online");
});
it("câmera pausada não é falha nem entra na conta", () => {
	expect(cameraSignal(undefined, { ok: false, message: "indisponível" }, false)).toBe("paused");
	expect(countSignals(["online", "paused", "offline"])).toEqual({ online: 1, unverified: 0, total: 2 });
});
it("conta pela mesma regra", () => {
	const signals = ["online", "unverified", "offline", "online"] as const;
	expect(countSignals([...signals])).toEqual({ online: 2, unverified: 1, total: 4 });
});
