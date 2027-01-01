import { randomUUID } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { mkdir, open, readFile, realpath, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { type Catalog, INDEX, openCatalog } from "./catalog";
import { floorOf, GB } from "./cleanup";
import type { DiskSettings } from "./settings";

export const FOLDER = "MyLocalCam";
const IDENTITY = "disco.json";
const PROBE = ".teste";
/** The service sees these as read-only (`ProtectSystem=full`). */
const SYSTEM = /^\/(usr|etc|boot|efi|proc|sys|dev)(\/|$)/;

/** Any folder can be chosen, so one with this name may belong to someone else. */
export function ownFolder(folder: string): boolean {
	if (!lstatSync(folder, { throwIfNoEntry: false })) return true;
	if (!lstatSync(folder).isDirectory()) return false;
	const names = readdirSync(folder);
	return !names.length || names.includes(IDENTITY) || names.includes(INDEX);
}

/** The mounted folders, as Linux lists them in `/proc/self/mountinfo`. */
export const mountPoints = (text: string) =>
	text
		.split("\n")
		.map((line) => line.split(" ")[4])
		.filter(Boolean)
		.map((folder) => folder.replace(/\\(\d{3})/g, (_, code) => String.fromCharCode(Number.parseInt(code, 8))));

export interface Space {
	free: number;
	total: number;
}
/** Without this list, as in Windows, every disk needs a limit. */
export const readMounts = async () => mountPoints(await readFile("/proc/self/mountinfo", "utf8").catch(() => ""));
export async function readSpace(folder: string): Promise<Space> {
	const { bavail, blocks, bsize } = await statfs(folder);
	return { free: bavail * bsize, total: blocks * bsize };
}

interface Dependencies {
	read(): DiskSettings[];
	write(disks: DiskSettings[]): void;
	mounts?(): Promise<string[]>;
	space?(folder: string): Promise<Space>;
	load?(root: string): Promise<Catalog>;
	log(message: string): void;
	/** A disk came, went or changed. */
	changed(): void;
	/** How long a disk may take to answer. */
	patience?: number;
	/** After a failure, for how long it must be left alone. */
	returnAfter?: number;
}
interface State {
	catalog: Catalog | null;
	problem: string | null;
	since: number;
	failedAt: number;
	space: Space | null;
	/** Nothing in it can be deleted, and more room is needed. */
	stuck: boolean;
	/** Almost no space left, whoever filled it. */
	full: boolean;
	/** Still waiting for a disk that hangs, or reading what is in it. */
	busy: boolean;
}

export class SlowDisk extends Error {}
/** A disk that hangs gives no error: it just never answers. */
export function within<T>(work: Promise<T>, time: number): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new SlowDisk("The disk did not respond.")), time);
		work.then(resolve, reject).finally(() => clearTimeout(timer));
	});
}

export function createDisks({
	read,
	write,
	mounts = readMounts,
	space = readSpace,
	load = openCatalog,
	log,
	changed,
	patience = 10_000,
	returnAfter = 60_000,
}: Dependencies) {
	const states = new Map<string, State>();
	const stateOf = (name: string): State => {
		const known = states.get(name);
		if (known) return known;
		const fresh: State = { catalog: null, problem: "The disk has not been checked yet.", since: Date.now(), failedAt: 0, space: null, stuck: false, full: false, busy: false };
		states.set(name, fresh);
		return fresh;
	};
	const rootOf = ({ folder }: DiskSettings) => path.join(folder, FOLDER);

	function setProblem(name: string, problem: string) {
		const state = stateOf(name);
		const wasWorking = state.problem === null;
		if (state.problem !== problem) log(`disk ${name}: ${problem}`);
		if (wasWorking) state.since = Date.now();
		state.problem = problem;
		state.catalog = null;
		if (wasWorking) changed();
	}

	/** Throws with the reason why nothing should be written there. */
	async function verify(disk: DiskSettings, tryWriting: boolean): Promise<Space> {
		if (disk.limit === null && !(await mounts()).includes(disk.folder)) throw new Error("The disk is not mounted.");
		let identity: unknown;
		try {
			identity = JSON.parse(await readFile(path.join(rootOf(disk), IDENTITY), "utf8")).id;
		} catch {
			throw new Error("The disk is missing the MyLocalCam identifier.");
		}
		if (identity !== disk.id) throw new Error("There is a different disk in this folder.");
		if (tryWriting) {
			const probe = path.join(rootOf(disk), `${PROBE}-${randomUUID()}`);
			const file = await open(probe, "wx");
			try {
				await file.write(randomUUID());
				await file.sync();
			} catch (error) {
				// A full disk works, and only the cleaning can help it.
				if ((error as NodeJS.ErrnoException).code !== "ENOSPC") throw error;
			} finally {
				// Each probe has its own name: one left behind at each attempt would pile up in a failing disk.
				await file.close().finally(() => rm(probe, { force: true }));
			}
		}
		return space(disk.folder);
	}

	async function inspectOne(disk: DiskSettings): Promise<void> {
		const state = stateOf(disk.name);
		if (state.busy) return;
		if (state.failedAt && Date.now() - state.failedAt < returnAfter) return;
		const work = verify(disk, state.problem !== null);
		state.busy = true;
		try {
			state.space = await within(work, patience);
			if (state.problem === null) return;
			// Opening may take long in a disk full of files, and that is not a failure.
			state.catalog = await load(rootOf(disk));
			if (states.get(disk.name) !== state) return;
			state.problem = null;
			state.failedAt = 0;
			state.since = Date.now();
			log(`disk ${disk.name}: in use`);
			changed();
		} catch (error) {
			setProblem(disk.name, (error as Error).message);
		} finally {
			// Already settled, unless the disk hangs: then only when it answers.
			void work
				.catch(() => {})
				.finally(() => {
					state.busy = false;
				});
		}
	}
	const find = (name: string) => {
		const disk = read().find((entry) => entry.name === name);
		if (!disk) throw new Error(`No disk named ${name}.`);
		return disk;
	};
	/** Throws with what is wrong with the folder. Creates nothing. */
	async function examine(typed: string, limit: number | null) {
		// The list of mounted folders has the real paths.
		const folder = await realpath(typed).catch((error: NodeJS.ErrnoException) => {
			if (error.code === "EACCES") throw new Error(`The service cannot access ${typed}: a folder in the path is accessible only to its owner. Mount the disk elsewhere, such as /mnt.`);
			throw new Error(`The folder ${typed} does not exist.`);
		});
		if (!(await stat(folder)).isDirectory()) throw new Error(`${folder} is not a directory.`);
		if (SYSTEM.test(folder)) throw new Error(`${folder} is a system directory. Choose another folder.`);
		if (read().some((disk) => disk.folder === folder)) throw new Error(`The folder ${folder} is already in use.`);
		const wanted = path.basename(folder) || "system";
		let name = wanted;
		for (let number = 2; read().some((disk) => disk.name === name); number++) name = `${wanted}-${number}`;
		if (limit === null && !(await mounts()).includes(folder))
			throw new Error("No disk is mounted at this folder. To use part of a system disk, specify --limit, for example --limit 40GB.");
		const room = await space(folder);
		if (limit === null && floorOf(room.total) > room.total / 2) throw new Error("This disk is too small to record.");
		if (limit !== null && limit > room.total - floorOf(room.total)) throw new Error("The limit exceeds the available disk capacity.");
		return { folder, name, room };
	}

	return {
		inspect: async () => void (await Promise.all(read().map(inspectOne))),
		healthy: () =>
			new Set(
				read()
					.map(({ name }) => name)
					.filter((name) => states.get(name)?.problem === null && !states.get(name)?.full),
			),
		catalog: (name: string) => states.get(name)?.catalog ?? null,
		/** All that is recorded, wherever it is. */
		catalogs: () => read().flatMap(({ name }) => states.get(name)?.catalog ?? []),
		settings: read,
		/** Heard from who was writing: do not wait for the next inspection. */
		failed(name: string, error: Error) {
			const state = stateOf(name);
			// A file left open in a disk already gone fails later, and says nothing about the disk that comes back.
			if (state.problem !== null) return;
			state.failedAt = Date.now();
			setProblem(name, `Recording failed: ${error.message}`);
		},
		/** What the cleaning found. */
		setRoom(name: string, stuck: boolean, full: boolean) {
			const state = stateOf(name);
			const before = state.full;
			Object.assign(state, { stuck, full });
			if (before !== full) changed();
		},
		space: (disk: DiskSettings) => within(space(disk.folder), patience),
		describe: () =>
			read().map((disk) => {
				const { problem, since, space: room, stuck, full, catalog } = stateOf(disk.name);
				return { ...disk, problem, since, space: room, stuck, full, used: catalog?.used() ?? 0 };
			}),

		examine,
		async add(typed: string, limit: number | null): Promise<DiskSettings> {
			const { folder, name, room } = await examine(typed, limit);
			await mkdir(path.join(folder, FOLDER), { mode: 0o750 }).catch((error: NodeJS.ErrnoException) => {
				if (error.code !== "EEXIST") throw error;
			});
			const file = path.join(folder, FOLDER, IDENTITY);
			// A disk that was already used here keeps its video.
			const identity = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
				if (error.code === "ENOENT") return null;
				throw error;
			});
			const known: unknown = identity === null ? null : JSON.parse(identity)?.id;
			if (identity !== null && (typeof known !== "string" || !known.trim())) throw new Error("Invalid disk identity.");
			const id = typeof known === "string" ? known : randomUUID();
			if (read().some((disk) => disk.id === id)) throw new Error("This disk is already in use under another name.");
			if (!known) {
				const handle = await open(file, "wx");
				try {
					await handle.write(JSON.stringify({ id, name }));
					await handle.sync();
				} finally {
					await handle.close();
				}
			}
			const disk = { id, name, folder, limit, reserve: false, capacity: limit ?? room.total };
			write([...read(), disk]);
			states.delete(name);
			await inspectOne(disk);
			return disk;
		},
		setReserve(name: string, reserve: boolean) {
			find(name);
			write(read().map((disk) => (disk.name === name ? { ...disk, reserve } : disk)));
			changed();
		},
		/** The video stays in it. */
		remove(name: string) {
			find(name);
			write(read().filter((disk) => disk.name !== name));
			states.delete(name);
			changed();
		},
	};
}
export type Disks = ReturnType<typeof createDisks>;
export const parseSize = (text: string): number => {
	const [, value, unit] = /^(\d+(?:[.,]\d+)?)\s*(GB|TB)$/i.exec(text.trim()) ?? [];
	const size = Number(value?.replace(",", ".")) * (unit?.toUpperCase() === "TB" ? 1024 * GB : GB);
	if (!(size >= GB)) throw new Error("Specify the limit in GB or TB, for example 40GB.");
	return size;
};
