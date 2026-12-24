import { expect, it } from "vitest";
import { summarizeMemory } from "../src/main/appMetrics";

const MB = 1024;
const process = (type: string, own: number, workingSetSize: number) => ({
	type,
	memory: { privateBytes: own * MB, workingSetSize: workingSetSize * MB },
});

it("soma só a memória própria, sem contar a compartilhada em cada processo", () => {
	const memory = summarizeMemory([
		process("Browser", 88, 124),
		process("GPU", 296, 269),
		process("Tab", 86, 268),
		process("Tab", 40, 250),
		process("Utility", 15, 242),
		process("Utility", 13, 195),
	]);
	expect(memory).toEqual({
		total: 538 * MB * 1024,
		interface: 126 * MB * 1024,
		video: 296 * MB * 1024,
		main: 88 * MB * 1024,
		other: 28 * MB * 1024,
	});
});

it("usa a memória total do processo quando a própria não está disponível", () => {
	const memory = summarizeMemory([{ type: "GPU", memory: { workingSetSize: 10 * MB } }]);
	expect(memory.video).toBe(10 * MB * 1024);
});
