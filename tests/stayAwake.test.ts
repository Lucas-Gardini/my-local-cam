import { expect, it } from "vitest";
import { inside, shouldStayAwake, shouldStayOn } from "../src/main/stayAwake";

const at = (time: string) => new Date(`2026-12-27T${time}:00`);
const on = { keepAwake: true, sleepFrom: null, sleepTo: null };
const night = { keepAwake: true, sleepFrom: "23:00", sleepTo: "06:30" };

it("segura a tela só com a opção ligada, Ao vivo visível e o app desbloqueado", () => {
	expect(shouldStayAwake(on, { watching: true, locked: false, now: at("12:00") })).toBe(true);
	expect(shouldStayAwake({ ...on, keepAwake: false }, { watching: true, locked: false, now: at("12:00") })).toBe(false);
	expect(shouldStayAwake(on, { watching: false, locked: false, now: at("12:00") })).toBe(false);
	expect(shouldStayAwake(on, { watching: true, locked: true, now: at("12:00") })).toBe(false);
});
it("deixa a tela apagar no horário escolhido, mesmo passando da meia-noite", () => {
	const awake = (time: string) => shouldStayAwake(night, { watching: true, locked: false, now: at(time) });
	expect(["22:59", "23:00", "03:00", "06:29", "06:30"].map(awake)).toEqual([true, false, false, false, true]);
	expect(inside("12:00", "13:00", at("12:30"))).toBe(true);
	expect(inside("12:00", "13:00", at("23:30"))).toBe(false);
});
it("horário igual ou incompleto não vale", () => {
	expect(inside("08:00", "08:00", at("08:00"))).toBe(false);
	expect(shouldStayAwake({ ...night, sleepTo: null }, { watching: true, locked: false, now: at("23:30") })).toBe(true);
});

it("segura o computador só com alguém assistindo e, por padrão, só na tomada", () => {
	expect(shouldStayOn("plugged", { watching: true, onBattery: false })).toBe(true);
	expect(shouldStayOn("plugged", { watching: true, onBattery: true })).toBe(false);
	expect(shouldStayOn("always", { watching: true, onBattery: true })).toBe(true);
	expect(shouldStayOn("never", { watching: true, onBattery: false })).toBe(false);
	for (const mode of ["plugged", "always", "never"] as const)
		expect(shouldStayOn(mode, { watching: false, onBattery: false })).toBe(false);
});
