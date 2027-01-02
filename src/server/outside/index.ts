import { type ChildProcess, spawn as spawnProcess } from "node:child_process";
import { renameSync } from "node:fs";
import path from "node:path";
import { t } from "@shared/i18n";
import type { OutsidePermissions, OutsideState } from "@shared/outside.types";
import { z } from "zod";
import type { ConnectionCipher } from "../../main/storage/connectionStorage";
import { openJsonStore } from "../files";
import { type BridgeCode, decodeBridgeCode } from "./code";
import * as real from "./enroll";
import { openOutsideDevices } from "./devices";
import { createDirect } from "./direct";
import { createEntry, type Shown } from "./entry";
import { type BridgeLink, createTunnel } from "./tunnel";

const deviceSchema = z.object({
	id: z.string(),
	name: z.string(),
	tokenHash: z.string(),
	lastSeen: z.number(),
	// Absent would mean every camera, which does not exist here.
	cameraIds: z.array(z.string()),
	// Absent is no, as in the phones granted before these existed.
	recordings: z.boolean().optional(),
	control: z.boolean().optional(),
	lastAddress: z.string().optional(),
});
const savedSchema = z.object({
	enabled: z.boolean(),
	link: z.object({ name: z.string(), secret: z.string() }).nullable(),
	devices: z.array(deviceSchema),
});
const secretSchema = z.object({ address: z.string(), port: z.number(), hostKey: z.string(), key: z.string() });
type Saved = z.infer<typeof savedSchema>;
const EMPTY: Saved = { enabled: false, link: null, devices: [] };

interface Dependencies {
	data: string;
	/** Only of this user, and gone when the computer turns off. */
	run: string;
	cipher: ConnectionCipher;
	shown: Shown;
	/** For video straight through the network of the house. `webrtcPort` is the one of go2rtc, in this computer. */
	home: { port: number; host?: string; webrtcPort: number; address(): Promise<string | undefined> };
	changed(): void;
	log(message: string): void;
	spawn?(args: string[]): ChildProcess;
	createKey?: typeof real.createKey;
	ask?: typeof real.askOther;
	enroll?(code: BridgeCode, publicKey: string, folder: string): Promise<void>;
}

/** The access from the internet, off until the user links a server of theirs. */
export function openOutside({
	data,
	run,
	cipher,
	shown,
	home,
	changed,
	log,
	spawn = (args) => spawnProcess("ssh", args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true }),
	createKey = real.createKey,
	ask = real.askOther,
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
	const access = openOutsideDevices({
		read: () => store.store.devices,
		write: (devices) => store.set("devices", z.array(deviceSchema).parse(devices)),
		now: Date.now,
	});
	let ticks = 0;
	const timer = setInterval(() => {
		active?.entry.sweep();
		// The package there may be updated at any time.
		if (ticks % 720 === 0) active?.tunnel.askVersion();
		if (++ticks % 3 === 0) active?.entry.heartbeat();
	}, 5000);
	timer.unref();
	let active: { entry: ReturnType<typeof createEntry>; direct: ReturnType<typeof createDirect>; tunnel: ReturnType<typeof createTunnel> } | null = null;
	let disposed = false;
	/** How many times it was turned off. */
	let offs = 0;
	let queue: Promise<unknown> = Promise.resolve();

	async function stop() {
		const closing = active;
		active = null;
		// Who is watching leaves now. ssh may take seconds to end.
		await Promise.all([closing?.entry.close(), closing?.direct.close(), closing?.tunnel.stop()]);
	}
	async function start() {
		const { enabled, link } = store.store;
		const secret = secretOf(store.store);
		if (disposed || active || !enabled || !link || !secret) return;
		const socket = path.join(run, "fora.sock");
		const direct = createDirect(home);
		const entry = createEntry({ ...shown, name: link.name, access, direct, changed });
		await entry.listenAt(socket);
		// Without it, the video goes on through the server in the cloud.
		await direct.listen(home.port, home.host).catch((error: Error) => log(`outside access: no direct video in the house: ${error.message}`));
		// Turned off meanwhile, without waiting for this.
		if (disposed || !store.store.enabled) {
			await Promise.all([entry.close(), direct.close()]);
			return;
		}
		try {
			active = { entry, direct, tunnel: createTunnel({ link: secret, folder: run, socket, spawn, ask, changed }) };
		} catch (error) {
			await entry.close();
			await direct.close();
			throw error;
		}
	}
	const state = (): OutsideState => ({
		link: store.store.link && { name: store.store.link.name },
		enabled: store.store.enabled,
		status: active?.tunnel.status() ?? "off",
		failure: active?.tunnel.failure() ?? null,
		direct: active?.direct.port() ?? null,
		version: active?.tunnel.version(),
		devices: access.list().map(({ id, name, lastSeen, lastAddress = null, cameraIds = [], recordings, control }) => {
			const known = shown.known();
			return {
				id,
				name,
				lastSeen,
				lastAddress,
				cameraIds: cameraIds.filter((camera) => known.includes(camera)),
				recordings: recordings === true,
				control: control === true,
				watching: active?.entry.isWatching(id) ?? false,
			};
		}),
		pairing: access.pairing(),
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
	function check(cameraIds: string[]) {
		const known = shown.known();
		if (!cameraIds.every((id) => known.includes(id))) throw new Error(t("Câmera não encontrada."));
	}
	/** Without waiting for a VPS that does not answer. Linking reads the devices again when it ends. */
	async function changeNow(work: () => void): Promise<OutsideState> {
		try {
			work();
			active?.entry.sweep();
			return state();
		} finally {
			changed();
		}
	}
	async function save(next: Saved) {
		// First on disk: if it refuses, what was working goes on.
		store.store = next;
		if (!next.enabled) access.cancel();
		await stop();
		await start();
	}
	/** At once, also while the VPS makes a new link wait: that one then ends turned off. */
	async function turnOff(): Promise<OutsideState> {
		try {
			store.store = { ...store.store, enabled: false };
			offs++;
			access.cancel();
			const stopping = stop();
			queue = Promise.all([queue, stopping]).catch(() => {});
			changed();
			await stopping;
			return state();
		} finally {
			changed();
		}
	}
	const ready = start().catch((error: Error) => log(`outside access: ${error.message}`));
	queue = ready;

	return {
		ready,
		access,
		state,
		/** Somebody is looking: the version may have changed. */
		look: () => active?.tunnel.askVersion(),
		link(typed: string) {
			const before = offs;
			return change(async () => {
				const code = decodeBridgeCode(typed);
				if (!code) throw new Error(t("Este não é um código da VPS. Copie-o inteiro e tente de novo."));
				const { key, publicKey } = await createKey(run);
				await enroll(code, publicKey, run);
				const { address, port, hostKey, name } = code;
				await save({ ...store.store, enabled: offs === before, link: { name, secret: cipher.encrypt(JSON.stringify({ address, port, hostKey, key })) } });
			});
		},
		enable(on: boolean) {
			const before = offs;
			// What was asked before turning off, and waited, does not turn it on again.
			return on ? change(() => save({ ...store.store, enabled: offs === before && !!store.store.link })) : turnOff();
		},
		async forget() {
			await turnOff();
			return change(() => save(EMPTY));
		},
		pair: (cameraIds: string[], { recordings = false, control = false }: OutsidePermissions = {}) =>
			change(async () => {
				if (!active) throw new Error(t("Acesso desligado."));
				if (!cameraIds.length) throw new Error(t("Escolha ao menos uma câmera."));
				check(cameraIds);
				access.pair({ cameraIds, recordings, control });
			}),
		changeDevice: (id: string, input: { name?: string; cameraIds?: string[] } & OutsidePermissions) =>
			changeNow(() => {
				if (!access.list().some((device) => device.id === id)) throw new Error(t("Aparelho não encontrado."));
				check(input.cameraIds ?? []);
				access.change(id, input);
			}),
		/** Null: all of them, and the code that nobody has used yet. */
		revoke: (id: string | null) =>
			changeNow(() => {
				if (id === null) access.cancel();
				for (const device of access.list()) if (id === null || device.id === id) access.revoke(device.id);
			}),
		async dispose() {
			disposed = true;
			clearInterval(timer);
			await Promise.all([queue, stop()]);
			await stop();
		},
	};
}
