import type { AppMemory } from "@shared/ipc.types";

type ProcessMemory = {
	type: string;
	memory: { workingSetSize: number; privateBytes?: number };
};
const groups: Record<string, Exclude<keyof AppMemory, "total">> = {
	Browser: "main",
	Tab: "interface",
	GPU: "video",
};

/** Bytes owned by each process. Working sets can't be added up: they repeat the shared pages. */
export function summarizeMemory(processes: ProcessMemory[]): AppMemory {
	const result: AppMemory = { total: 0, interface: 0, video: 0, main: 0, other: 0 };
	for (const { type, memory } of processes) {
		const bytes = (memory.privateBytes ?? memory.workingSetSize) * 1024;
		result[groups[type] ?? "other"] += bytes;
		result.total += bytes;
	}
	return result;
}
