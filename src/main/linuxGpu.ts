import { readdir, readFile, readlink } from "node:fs/promises";
import type { EngineUse } from "./gpuLoad";

export interface SystemFiles {
	list(path: string): Promise<string[]>;
	link(path: string): Promise<string>;
	text(path: string): Promise<string>;
}
const system: SystemFiles = {
	list: (path) => readdir(path),
	link: (path) => readlink(path),
	text: (path) => readFile(path, "utf8"),
};

/** Drivers whose kernel counters tell how long each program kept the 3D engine busy. */
const DRIVERS = new Set(["amdgpu", "i915", "xe"]);
/** Looking for programs that opened the GPU costs far more than reading the known ones. */
const SEARCH_EVERY = 6;

/** With any other card, a game running on it would go unnoticed: better not to offer the option. */
export async function linuxGpuReadable(files: SystemFiles = system): Promise<boolean> {
	try {
		const cards = (await files.list("/sys/class/drm")).filter((name) => /^card\d+$/.test(name));
		const drivers = await Promise.all(
			cards.map((card) => files.link(`/sys/class/drm/${card}/device/driver`).then((path) => path.split("/").at(-1) ?? "")),
		);
		return drivers.length > 0 && drivers.every((driver) => DRIVERS.has(driver));
	} catch {
		return false;
	}
}

interface Usage {
	/** The same client may appear in several descriptors and programs. */
	client: string;
	busy: number;
	/** GPU clock, on the drivers that count cycles instead of nanoseconds. */
	total?: number;
}

/** Null when the descriptor has no standard counters. */
export function parseUsage(text: string): Usage | null {
	const values = new Map<string, string>();
	for (const line of text.split("\n")) {
		const at = line.indexOf(":");
		if (line.startsWith("drm-")) values.set(line.slice(0, at), line.slice(at + 1).trim());
	}
	const id = values.get("drm-client-id");
	if (!id) return null;
	const client = `${values.get("drm-pdev") ?? ""}/${id}`;
	const number = (key: string) => Number.parseInt(values.get(key) ?? "0", 10) || 0;
	const total = number("drm-total-cycles-rcs");
	if (total) return { client, busy: number("drm-cycles-rcs"), total };
	// amdgpu leaves the counter out while it is zero.
	return { client, busy: number("drm-engine-gfx") + number("drm-engine-render") };
}

/**
 * Reads what the kernel already counts in /proc, for the programs of the same user. Nothing is
 * spawned. The first reading is null, as a rate needs two.
 */
export function openLinuxGpu(own: () => Set<number>, files: SystemFiles = system, now = () => performance.now()) {
	/** Descriptors that belong to a GPU, by program. Empty for the ones that do not use it. */
	const known = new Map<number, string[]>();
	let last = new Map<string, Usage & { at: number }>();
	let round = 0;
	let supported: boolean | undefined;

	async function descriptors(pid: number) {
		const names = await files.list(`/proc/${pid}/fd`).catch(() => []);
		const targets = await Promise.all(names.map((fd) => files.link(`/proc/${pid}/fd/${fd}`).catch(() => "")));
		return names.filter((_, index) => targets[index]?.startsWith("/dev/dri/"));
	}

	return async (): Promise<EngineUse[] | null> => {
		const mine = own();
		const running = new Set((await files.list("/proc")).filter((name) => /^\d+$/.test(name)).map(Number));
		for (const pid of known.keys()) if (!running.has(pid)) known.delete(pid);
		const all = round++ % SEARCH_EVERY === 0;
		// One program at a time keeps this from competing with the video.
		for (const pid of running)
			if (!mine.has(pid) && (all || !known.has(pid))) known.set(pid, await descriptors(pid));

		const first = last.size === 0 && supported === undefined;
		const current: typeof last = new Map();
		const items: EngineUse[] = [];
		for (const [pid, fds] of known) {
			for (const fd of mine.has(pid) ? [] : fds) {
				const text = await files.text(`/proc/${pid}/fdinfo/${fd}`).catch(() => null);
				if (text === null) continue;
				const usage = parseUsage(text);
				if (!usage) {
					supported ??= false;
					continue;
				}
				supported = true;
				if (current.has(usage.client)) continue;
				const at = now();
				const before = last.get(usage.client);
				// The counters may go back for a moment.
				const busy = Math.max(usage.busy, before?.busy ?? 0);
				current.set(usage.client, { ...usage, busy, at });
				if (!before) continue;
				const elapsed =
					usage.total !== undefined && before.total !== undefined
						? usage.total - before.total
						: (at - before.at) * 1e6;
				if (elapsed > 0) items.push({ name: `pid_${pid}_${usage.client}`, value: ((busy - before.busy) / elapsed) * 100 });
			}
		}
		if (supported === false) throw new Error("O kernel não informa o uso da placa por programa");
		last = current;
		return first ? null : items;
	};
}
