import { expect, it } from "vitest";
import { createLoadDetector, heaviestProgram } from "../src/main/gpuLoad";
import { adaptiveNow } from "../src/renderer/src/lib/player";
import { updatePreferencesInputSchema } from "../src/shared/schemas";

/** Feeds one reading every 5 s and returns the state after each one. */
function run(loads: (number | null)[]) {
	const detect = createLoadDetector();
	return loads.map((load, i) => detect(load, i * 5000));
}

it("ativa só depois de 10 segundos seguidos acima de 40%", () => {
	expect(run([90, 90, 90])).toEqual([false, false, true]);
	expect(run([90, 90, 10, 90, 90, 90])).toEqual([false, false, false, false, false, true]);
	expect(run([39, 39, 39, 39])).toEqual([false, false, false, false]);
});

it("volta só depois de 1 minuto seguido abaixo de 20%", () => {
	const active = [90, 90, 90];
	const quiet = Array(12).fill(5);
	expect(run([...active, ...quiet]).at(-1)).toBe(true);
	expect(run([...active, ...quiet, 5]).at(-1)).toBe(false);
	// A loading screen in the middle starts the minute over.
	expect(run([...active, ...quiet, 30, ...quiet]).at(-1)).toBe(true);
});

it("ignora uma leitura que falhou, sem mudar o estado", () => {
	expect(run([90, null, 90])).toEqual([false, false, true]);
	expect(run([null, null, null])).toEqual([false, false, false]);
});

it("soma o uso por programa e ignora o próprio app", () => {
	const items = [
		{ name: "pid_10_luid_0x0_0x1_phys_0_eng_0_engtype_3D", value: 30 },
		{ name: "pid_10_luid_0x0_0x1_phys_0_eng_1_engtype_3D", value: 15 },
		{ name: "pid_20_luid_0x0_0x1_phys_0_eng_0_engtype_3D", value: 40 },
		{ name: "pid_99_luid_0x0_0x1_phys_0_eng_0_engtype_3D", value: 95 },
		{ name: "_Total", value: 100 },
	];
	expect(heaviestProgram(items, new Set([99]))).toBe(45);
	expect(heaviestProgram([], new Set())).toBe(0);
});

it("aplica a qualidade adaptativa conforme o modo escolhido", () => {
	const base = { defaultQuality: "high" as const, gpuBusy: false };
	expect(adaptiveNow({ ...base, adaptive: false, gpuBusy: true })).toBe(false);
	expect(adaptiveNow({ ...base, adaptive: true })).toBe(true);
	expect(adaptiveNow({ ...base, adaptive: "auto" })).toBe(false);
	expect(adaptiveNow({ ...base, adaptive: "auto", gpuBusy: true })).toBe(true);
	// Already SD everywhere: adapting would raise the expanded camera to HD.
	expect(adaptiveNow({ adaptive: "auto", gpuBusy: true, defaultQuality: "low" })).toBe(false);
	expect(adaptiveNow(null)).toBe(false);
});

it("aceita os três modos, inclusive o formato já salvo", () => {
	for (const adaptive of [true, false, "auto"] as const)
		expect(updatePreferencesInputSchema.parse({ adaptive })).toEqual({ adaptive });
	expect(() => updatePreferencesInputSchema.parse({ adaptive: "sempre" })).toThrow();
});
