import { expect, it } from "vitest";
import { OPENING_LIMIT, OPENING_MIN, openingDone, openingSignal } from "../src/renderer/src/lib/opening";

it("sai quando todas responderam, mas nunca antes do desenho terminar", () => {
	expect(openingDone(["live", "failed"], OPENING_MIN - 1)).toBe(false);
	expect(openingDone(["live", "failed"], OPENING_MIN)).toBe(true);
	expect(openingDone([], OPENING_MIN)).toBe(true);
});

it("espera quem ainda conecta só até o limite", () => {
	expect(openingDone(["live", "waiting"], OPENING_LIMIT - 1)).toBe(false);
	expect(openingDone(["live", "waiting"], OPENING_LIMIT)).toBe(true);
	expect(openingDone(null, OPENING_LIMIT - 1)).toBe(false);
	expect(openingDone(null, OPENING_LIMIT)).toBe(true);
});

it("conta a primeira falha como resposta", () => {
	expect(openingSignal(undefined)).toBe("waiting");
	expect(openingSignal({ status: "connecting" })).toBe("waiting");
	expect(openingSignal({ status: "online" })).toBe("live");
	for (const status of ["reconnecting", "offline", "stalled", "idle"] as const)
		expect(openingSignal({ status })).toBe("failed");
	expect(openingSignal(undefined, true)).toBe("failed");
});
