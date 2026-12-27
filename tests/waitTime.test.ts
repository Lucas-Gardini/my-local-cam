import { expect, it } from "vitest";
import { formatWait } from "../src/shared/waitTime";

it("mostra a espera arredondada para cima, sem chegar a zero antes da hora", () => {
	expect(formatWait(1)).toBe("1 s");
	expect(formatWait(4_200)).toBe("5 s");
	expect(formatWait(60_000)).toBe("1 min");
	expect(formatWait(299_500)).toBe("5 min");
	expect(formatWait(250_000)).toBe("4 min 10 s");
});
