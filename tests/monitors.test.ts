import { expect, it } from "vitest";
import { chooseMonitor, describeMonitors, layoutFor, matchMonitor, rememberLayout, toOpen } from "../src/main/monitors";

const display = (id: number, x: number, label = "", width = 1920, height = 1080) => ({
	id,
	label,
	bounds: { x, y: 0, width, height },
});
const main = display(1, 0, "DELL");
const second = display(2, 1920, "LG");
const third = display(3, 3840, "LG");

it("sem escolha, abre em todos os outros monitores", () => {
	expect(toOpen([], [main, second, third], main.id)).toEqual([second, third]);
});
it("abre só nos escolhidos e ignora o que está desconectado", () => {
	const saved = chooseMonitor([], second, false);
	expect(toOpen(saved, [main, second, third], main.id)).toEqual([third]);
	expect(toOpen(saved, [main, second], main.id)).toEqual([]);
	expect(toOpen(chooseMonitor(saved, second, true), [main, second], main.id)).toEqual([second]);
});
it("guarda o layout de cada monitor, sem perder o do que foi desligado", () => {
	let saved = rememberLayout([], second, "sala");
	saved = rememberLayout(saved, third, "quintal");
	saved = rememberLayout(saved, second, "garagem");
	expect(saved).toHaveLength(2);
	expect([second, third, main].map((monitor) => layoutFor(saved, monitor))).toEqual(["garagem", "quintal", null]);
	expect(layoutFor(chooseMonitor(saved, second, false), second)).toBe("garagem");
});
it("reconhece o monitor que voltou com outro número", () => {
	const saved = rememberLayout([], second, "sala");
	expect(matchMonitor(saved, { ...second, id: 77 })?.layoutId).toBe("sala");
	// Same model in another place, or the same place with another model.
	expect(matchMonitor(saved, { ...third, id: 78 })).toBeUndefined();
	expect(matchMonitor(saved, { ...second, id: 79, label: "Samsung" })).toBeUndefined();
	const updated = rememberLayout(saved, { ...second, id: 77 }, "quintal");
	expect(updated).toHaveLength(1);
	expect(updated[0].id).toBe(77);
});
it("descreve os monitores para a tela de ajustes", () => {
	const saved = chooseMonitor([], third, false);
	expect(describeMonitors(saved, [main, second, { ...third, label: "" }], main.id)).toEqual([
		{ id: 1, name: "DELL", size: "1920×1080", main: true, chosen: true },
		{ id: 2, name: "LG", size: "1920×1080", main: false, chosen: true },
		{ id: 3, name: "Monitor 3", size: "1920×1080", main: false, chosen: false },
	]);
});
