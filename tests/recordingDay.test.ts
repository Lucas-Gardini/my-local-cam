import { expect, it } from "vitest";
import { clock, dayOf, joined, moveDay, nearest, readClock } from "../src/renderer/src/lib/recordings";

const piece = (from: number, to: number, event: "continuous" | "motion" = "continuous") => ({ from, to, event });

it("lê e escreve o horário do dia", () => {
	expect(clock(36_309.7)).toBe("10:05:09");
	expect(readClock("10:05:09")).toBe(36_309);
	expect(readClock("10:05")).toBe(36_300);
	for (const wrong of ["", "24:00", "10:60", "10h05"]) expect(readClock(wrong)).toBeNull();
});
it("muda de dia pelo calendário", () => {
	expect(dayOf(new Date(2026, 11, 27, 23, 59))).toBe("2026-12-27");
	expect(moveDay("2026-12-31", 1)).toBe("2027-01-01");
	expect(moveDay("2028-03-01", -1)).toBe("2028-02-29");
});
it("vai para a gravação seguinte quando não há nada na hora escolhida", () => {
	const day = [piece(100, 200), piece(500, 600)];
	expect(nearest(day, 150)).toBe(150);
	expect(nearest(day, 300)).toBe(500);
	expect(nearest(day, -5)).toBe(100);
	expect(nearest(day, 600)).toBeNull();
});
it("junta os arquivos seguidos do mesmo tipo", () => {
	expect(joined([piece(0, 100), piece(101, 200), piece(200, 250, "motion"), piece(300, 400)])).toEqual([
		piece(0, 200),
		piece(200, 250, "motion"),
		piece(300, 400),
	]);
});
