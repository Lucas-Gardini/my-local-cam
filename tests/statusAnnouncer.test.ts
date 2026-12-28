import { expect, it } from "vitest";
import { createStatusAnnouncer } from "../src/renderer/src/lib/statusAnnouncer";

const list = (cameras: Record<string, string>) =>
	Object.entries(cameras).map(([name, status]) => ({ id: name, name, status }));
const portao = (status: string) => list({ Portão: status });

it("fala da queda e da volta uma vez, sem as tentativas no meio", () => {
	const next = createStatusAnnouncer();
	expect(["connecting", "online", "reconnecting", "offline", "reconnecting", "offline", "stalled", "online", "online"].map((s) => next(portao(s)))).toEqual([
		"", "", "", "Portão: sem sinal.", "", "", "", "Portão: ao vivo de novo.", "",
	]);
});

it("não fala da primeira conexão nem de um vídeo fechado, mas fala de quem nunca abriu", () => {
	const next = createStatusAnnouncer();
	expect(next(portao("online"))).toBe("");
	expect(next([])).toBe("");
	expect(next(portao("offline"))).toBe("Portão: sem sinal.");
	expect(next([])).toBe("");
	expect(next(portao("online"))).toBe("");
});

it("junta várias em uma fala", () => {
	const next = createStatusAnnouncer();
	next(list({ A: "online", B: "online", C: "offline" }));
	expect(next(list({ A: "offline", B: "stalled", C: "online" }))).toBe("A, B: sem sinal. C: ao vivo de novo.");
});
