import { expect, it } from "vitest";
import { heaviestProgram } from "../src/main/gpuLoad";
import { linuxGpuReadable, openLinuxGpu, parseUsage, type SystemFiles } from "../src/main/linuxGpu";

const amd = (client: number, ns?: number) =>
	`pos:\t0\nflags:\t02100002\ndrm-driver:\tamdgpu\ndrm-client-id:\t${client}\ndrm-pdev:\t0000:03:00.0\ndrm-memory-vram:\t10 KiB\n${ns === undefined ? "" : `drm-engine-gfx:\t${ns} ns\n`}`;
const intel = (client: number, ns: number) =>
	`drm-driver:\ti915\ndrm-client-id:\t${client}\ndrm-pdev:\t0000:00:02.0\ndrm-engine-render:\t${ns} ns\ndrm-engine-video:\t999 ns\n`;
const xe = (client: number, cycles: number, total: number) =>
	`drm-driver:\txe\ndrm-client-id:\t${client}\ndrm-pdev:\t0000:00:02.0\ndrm-cycles-rcs:\t${cycles}\ndrm-total-cycles-rcs:\t${total}\n`;

/** `programs`: pid → descriptor → [where it points, its counters]. */
function machine(programs: Record<number, Record<string, [string, string]>>, drivers: string[] = ["amdgpu"]) {
	const reads: string[] = [];
	const find = (path: string) => {
		const [, , pid, , fd] = path.split("/");
		const entry = programs[Number(pid)]?.[fd ?? ""];
		if (!entry) throw new Error("ENOENT");
		return entry;
	};
	const files: SystemFiles = {
		async list(path) {
			reads.push(path);
			if (path === "/proc") return [...Object.keys(programs), "meminfo", "self"];
			if (path === "/sys/class/drm") return ["version", "renderD128", ...drivers.flatMap((_, i) => [`card${i}`, `card${i}-HDMI-A-1`])];
			const program = programs[Number(path.split("/")[2])];
			if (!program) throw new Error("EACCES");
			return Object.keys(program);
		},
		async link(path) {
			const card = /card(\d+)\/device/.exec(path);
			return card ? `../../bus/pci/drivers/${drivers[Number(card[1])]}` : find(path)[0];
		},
		text: async (path) => find(path)[1],
	};
	return { files, reads };
}
const GPU = "/dev/dri/renderD128";

it("lê o tempo de uso da AMD e da Intel, e ignora o motor de vídeo", () => {
	expect(parseUsage(amd(7, 500))).toEqual({ client: "0000:03:00.0/7", busy: 500 });
	expect(parseUsage(amd(7))?.busy).toBe(0);
	expect(parseUsage(intel(8, 300))).toEqual({ client: "0000:00:02.0/8", busy: 300 });
	expect(parseUsage(xe(9, 40, 100))).toEqual({ client: "0000:00:02.0/9", busy: 40, total: 100 });
	expect(parseUsage("pos:\t0\nflags:\t02\n")).toBeNull();
});

it("só oferece a opção quando todas as placas são legíveis", async () => {
	expect(await linuxGpuReadable(machine({}, ["amdgpu"]).files)).toBe(true);
	expect(await linuxGpuReadable(machine({}, ["i915", "amdgpu"]).files)).toBe(true);
	expect(await linuxGpuReadable(machine({}, ["i915", "nvidia"]).files)).toBe(false);
	expect(await linuxGpuReadable(machine({}, []).files)).toBe(false);
});

it("calcula o uso por programa, sem o próprio app e sem contar duas vezes", async () => {
	const programs: Parameters<typeof machine>[0] = {
		10: { 3: [GPU, amd(1, 0)], 4: [GPU, amd(1, 0)], 5: ["/home/a.txt", ""] },
		99: { 3: [GPU, amd(2, 0)] },
	};
	let now = 0;
	const own = new Set([99]);
	const read = openLinuxGpu(() => own, machine(programs).files, () => now);
	expect(await read()).toBeNull();
	now = 5000;
	const half = amd(1, 2.5e9);
	programs[10] = { 3: [GPU, half], 4: [GPU, half] };
	programs[99] = { 3: [GPU, amd(2, 5e9)] };
	expect(heaviestProgram((await read()) ?? [], own)).toBe(50);
	// A counter that goes back for a moment is not negative use.
	now = 10_000;
	programs[10] = { 3: [GPU, amd(1, 2.4e9)] };
	expect(heaviestProgram((await read()) ?? [], own)).toBe(0);
});

it("usa o relógio da própria placa quando o driver conta ciclos", async () => {
	const programs = { 10: { 3: [GPU, xe(1, 0, 1000)] as [string, string] } };
	const read = openLinuxGpu(() => new Set(), machine(programs).files, () => 0);
	await read();
	programs[10][3] = [GPU, xe(1, 750, 2000)];
	expect(heaviestProgram((await read()) ?? [], new Set())).toBe(75);
});

it("procura de novo os programas conhecidos só a cada seis leituras, e os novos na hora", async () => {
	const programs: Parameters<typeof machine>[0] = { 10: { 5: ["/home/a.txt", ""] } };
	const { files, reads } = machine(programs);
	const read = openLinuxGpu(() => new Set(), files);
	await read();
	programs[11] = { 3: [GPU, amd(1, 0)] };
	for (let i = 0; i < 5; i++) await read();
	const searches = (pid: number) => reads.filter((path) => path === `/proc/${pid}/fd`).length;
	expect([searches(10), searches(11)]).toEqual([1, 1]);
	await read();
	expect([searches(10), searches(11)]).toEqual([2, 2]);
});

it("falha quando o kernel é antigo demais, para a opção sumir", async () => {
	const read = openLinuxGpu(() => new Set(), machine({ 10: { 3: [GPU, "pos:\t0\n"] } }).files);
	await expect(read()).rejects.toThrow("kernel");
});

it.runIf(process.platform === "linux")("lê o /proc de verdade sem pesar", async () => {
	const read = openLinuxGpu(() => new Set());
	// A machine without a GPU has no counters, but the search is the same.
	const start = performance.now();
	await read().catch(() => {});
	const search = performance.now() - start;
	const again = performance.now();
	await read().catch(() => {});
	console.log(`uso da placa no Linux: busca ${search.toFixed(1)} ms, leitura ${(performance.now() - again).toFixed(1)} ms`);
	expect(search).toBeLessThan(1000);
});
