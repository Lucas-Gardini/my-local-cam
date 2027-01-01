import { type ChildProcess, spawn as spawnProcess } from "node:child_process";
import { renameSync } from "node:fs";
import path from "node:path";
import { t } from "@shared/i18n";
import type { OutsideState } from "@shared/outside.types";
import { z } from "zod";
import type { ConnectionCipher } from "../../main/storage/connectionStorage";
import { openJsonStore } from "../files";
import { type BridgeCode, decodeBridgeCode } from "./code";
import * as real from "./enroll";
import { createEntry } from "./entry";
import { type BridgeLink, createTunnel } from "./tunnel";

const savedSchema = z.object({ enabled: z.boolean(), link: z.object({ name: z.string(), secret: z.string() }).nullable() });
const secretSchema = z.object({ address: z.string(), port: z.number(), hostKey: z.string(), key: z.string() });
type Saved = z.infer<typeof savedSchema>;
const EMPTY: Saved = { enabled: false, link: null };

interface Dependencies {
	data: string;
	/** Only of this user, and gone when the computer turns off. */
	run: string;
	cipher: ConnectionCipher;
	changed(): void;
	log(message: string): void;
	spawn?(args: string[]): ChildProcess;
	createKey?: typeof real.createKey;
	enroll?(code: BridgeCode, publicKey: string, folder: string): Promise<void>;
}

/** The access from the internet, off until the user links a server of theirs. */
export function openOutside({
	data,
	run,
	cipher,
	changed,
	log,
	spawn = (args) => spawnProcess("ssh", args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true }),
	createKey = real.createKey,
	enroll = real.enroll,
}: Dependencies) {
	const file = path.join(data, "fora.json");
	const secretOf = ({ link }: Saved): BridgeLink | null => link && secretSchema.parse(JSON.parse(cipher.decrypt(link.secret)));
	/** The recording does not depend on this, so a damaged file is put aside instead of stopping everything. */
	function openStore() {
		try {
			const store = openJsonStore<Saved>(file, EMPTY);
			secretOf(savedSchema.parse(store.store));
			return store;
		} catch {
			log("outside access: fora.json was damaged and has been put aside. Link the server again.");
			renameSync(file, `${file}.danificado`);
			return openJsonStore<Saved>(file, EMPTY);
		}
	}
	const store = openStore();
	let active: { entry: ReturnType<typeof createEntry>; tunnel: ReturnType<typeof createTunnel> } | null = null;
	let disposed = false;
	let queue: Promise<unknown> = Promise.resolve();

	async function stop() {
		const closing = active;
		active = null;
		await closing?.tunnel.stop();
		await closing?.entry.close();
	}
	async function start() {
		const { enabled, link } = store.store;
		const secret = secretOf(store.store);
		if (disposed || active || !enabled || !link || !secret) return;
		const socket = path.join(run, "fora.sock");
		const entry = createEntry({ name: link.name });
		await entry.listen(socket);
		try {
			active = { entry, tunnel: createTunnel({ link: secret, folder: run, socket, spawn, changed }) };
		} catch (error) {
			await entry.close();
			throw error;
		}
	}
	const state = (): OutsideState => ({
		link: store.store.link && { name: store.store.link.name },
		enabled: store.store.enabled,
		status: active?.tunnel.status() ?? "off",
		failure: active?.tunnel.failure() ?? null,
	});
	/** One change at a time. */
	function change(work: () => Promise<void>): Promise<OutsideState> {
		const result = queue.then(async () => {
			try {
				await work();
				return state();
			} finally {
				changed();
			}
		});
		queue = result.catch(() => {});
		return result;
	}
	async function save(next: Saved) {
		// First on disk: if it refuses, what was working goes on.
		store.store = next;
		await stop();
		await start();
	}
	const ready = start().catch((error: Error) => log(`outside access: ${error.message}`));
	queue = ready;

	return {
		ready,
		state,
		link: (typed: string) =>
			change(async () => {
				const code = decodeBridgeCode(typed);
				if (!code) throw new Error(t("Este não é um código da VPS. Copie-o inteiro e tente de novo."));
				const { key, publicKey } = await createKey(run);
				await enroll(code, publicKey, run);
				const { address, port, hostKey, name } = code;
				await save({ enabled: true, link: { name, secret: cipher.encrypt(JSON.stringify({ address, port, hostKey, key })) } });
			}),
		enable: (on: boolean) => change(() => save({ ...store.store, enabled: on && !!store.store.link })),
		forget: () => change(() => save(EMPTY)),
		async dispose() {
			disposed = true;
			await queue;
			await stop();
		},
	};
}
