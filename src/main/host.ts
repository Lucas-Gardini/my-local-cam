import type { ConnectionCipher } from "./storage/connectionStorage";

/** What changes a single key at a time, always on disk. */
export interface KeyStore<T> {
	store: T;
	get<K extends keyof T>(key: K): T[K];
	set<K extends keyof T>(key: K, value: T[K]): void;
	onDidChange<K extends keyof T>(key: K, listener: () => void): void;
}

/**
 * What the code of the cameras needs from the program around it. The desktop app answers with Electron
 * (`electronHost.ts`), and the recording server with plain Node (`src/server`).
 */
export interface Host {
	dataFolder: string;
	/** Where go2rtc is. */
	resourcesFolder: string;
	cipher: ConnectionCipher;
	openStore<T extends object>(defaults: T): KeyStore<T>;
}

let provided: Host | null = null;
/** The first thing each program does. */
export function provideHost(host: Host): void {
	provided = host;
}
export function host(): Host {
	if (!provided) throw new Error("O programa ainda não disse onde guardar os dados.");
	return provided;
}
