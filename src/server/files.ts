import { closeSync, fchmodSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import path from "node:path";
import type { KeyStore } from "../main/host";

/** After a power failure there is the old content or the new one, whole. Without `mode`, only this user can read it. */
export function writeAtomic(file: string, contents: string | Uint8Array, mode = 0o600): void {
	const partial = `${file}.parcial`;
	const handle = openSync(partial, "w", mode);
	try {
		// Whatever the umask of who started it.
		if (process.platform !== "win32") fchmodSync(handle, mode);
		const data = typeof contents === "string" ? Buffer.from(contents) : contents;
		for (let at = 0; at < data.length; ) at += writeSync(handle, data, at);
		fsyncSync(handle);
	} finally {
		closeSync(handle);
	}
	renameSync(partial, file);
	syncFolder(path.dirname(file));
}

/** The name of a new file lives in its folder. Windows does not open folders, and needs none of this. */
function syncFolder(folder: string): void {
	if (process.platform === "win32") return;
	const handle = openSync(folder, "r");
	try {
		fsyncSync(handle);
	} finally {
		closeSync(handle);
	}
}

export function readIfAny(file: string): Buffer | null {
	try {
		return readFileSync(file);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/** A damaged file stops the program: starting over would lose the cameras without anyone noticing. */
export function openJsonStore<T extends object>(file: string, defaults: T): KeyStore<T> {
	const saved = readIfAny(file);
	let store = structuredClone(defaults);
	if (saved) {
		try {
			store = { ...store, ...JSON.parse(saved.toString("utf8")) };
		} catch {
			throw new Error(`O arquivo ${path.basename(file)} está danificado.`);
		}
	}
	const listeners = new Map<keyof T, (() => void)[]>();
	const write = (next: T) => {
		writeAtomic(file, JSON.stringify(next, null, "\t"));
		store = next;
	};
	return {
		get store() {
			return store;
		},
		set store(next) {
			write(structuredClone(next));
			for (const each of listeners.values()) for (const listener of each) listener();
		},
		get: (key) => structuredClone(store[key]),
		set(key, value) {
			write({ ...store, [key]: structuredClone(value) });
			for (const listener of listeners.get(key) ?? []) listener();
		},
		onDidChange: (key, listener) => void listeners.set(key, [...(listeners.get(key) ?? []), listener]),
	};
}
