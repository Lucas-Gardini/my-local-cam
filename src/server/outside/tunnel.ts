import type { ChildProcess } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { OutsideFailure } from "@shared/outside.types";
import { VERSION } from "@shared/versions";

/** In a folder that only nginx and the user of the bridge may enter: no other program there can pose as the home. */
const LISTEN = "/var/lib/mylocalcam-bridge/door/home.sock";
const USER = "mylocalcam-bridge";
const FIRST_WAIT = 1000;
const LONGEST_WAIT = 60_000;
/** A connection that lasted this long was a good one. */
const GOOD = 60_000;
const TAIL = 4096;
/** The screen may ask all the time. */
const ASK_AGAIN = 60_000;

export interface BridgeLink {
	address: string;
	port: number;
	hostKey: string;
	key: string;
}
type Files = { key: string; known: string };

const common = ({ port }: Pick<BridgeLink, "port">, { key, known }: Files) => [
	"-F", "none", "-T", "-p", String(port),
	...[
		"BatchMode=yes",
		"IdentitiesOnly=yes",
		`IdentityFile=${key}`,
		"StrictHostKeyChecking=yes",
		`UserKnownHostsFile=${known}`,
		"GlobalKnownHostsFile=none",
		"HostKeyAlgorithms=ssh-ed25519",
		"ConnectTimeout=15",
	].flatMap((option) => ["-o", option]),
];
/** The home chooses where the connections end. The other side only says that one arrived. */
export const sshArguments = (link: Pick<BridgeLink, "address" | "port">, files: Files, socket: string): string[] => [
	...common(link, files),
	...["ExitOnForwardFailure=yes", "ServerAliveInterval=15", "ServerAliveCountMax=3"].flatMap((option) => ["-o", option]),
	"-N", "-v",
	"-R", `${LISTEN}:${socket}`,
	`${USER}@${link.address}`,
];
/** The other side ignores what is asked: each key runs a single command, to link or to say the version. */
export const commandArguments = (link: Pick<BridgeLink, "address" | "port">, files: Files): string[] => [
	...common(link, files),
	`${USER}@${link.address}`,
];

/** The identity is written before the first word, so ssh refuses anyone else. */
export function writeIdentity({ address, port, hostKey, key }: BridgeLink, folder: string, prefix: string) {
	const files = { key: path.join(folder, `${prefix}-chave`), known: path.join(folder, `${prefix}-identidade`) };
	writeFileSync(files.key, key, { mode: 0o600 });
	// ssh only looks for the port in this file when it is not the usual one.
	writeFileSync(files.known, `${port === 22 ? address : `[${address}]:${port}`} ssh-ed25519 ${hostKey}\n`, { mode: 0o600 });
	return { files, remove: () => Object.values(files).forEach((file) => rmSync(file, { force: true })) };
}

export function readFailure(output: string): OutsideFailure {
	if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/.test(output)) return "identity";
	if (/Permission denied/.test(output)) return "refused";
	if (/remote port forwarding failed|remote forward failure/.test(output)) return "busy";
	return "unreachable";
}

interface Dependencies {
	link: BridgeLink;
	/** Only of this user, and gone when the computer turns off. */
	folder: string;
	/** Where the visits end. */
	socket: string;
	spawn(args: string[]): ChildProcess;
	/** Runs the only command of the key in the other side. */
	ask(args: string[]): Promise<{ code: number | null; output: string }>;
	changed(): void;
}

/** Keeps one connection to the other side for as long as it is on. */
export function createTunnel({ link, folder, socket, spawn, ask, changed }: Dependencies) {
	const identity = writeIdentity(link, folder, "fora");
	let child: ChildProcess | null = null;
	let gone: Promise<void> = Promise.resolve();
	let timer: NodeJS.Timeout | undefined;
	let connectedAt = 0;
	let failure: OutsideFailure | null = null;
	let wait = FIRST_WAIT;
	let stopped = false;
	/** Null: older than 0.53, which does not say. Undefined: not known yet. */
	let version: string | null | undefined;
	let askedAt = Number.NEGATIVE_INFINITY;

	async function askVersion() {
		if (!connectedAt || stopped || Date.now() - askedAt < ASK_AGAIN) return;
		askedAt = Date.now();
		const { code, output } = await ask(commandArguments(link, identity.files)).catch(() => ({ code: null, output: "" }));
		const said = output.trim();
		// The key of an old package runs /bin/false.
		const next = code === 0 && VERSION.test(said) ? said : code === 1 && !said ? null : version;
		if (stopped || next === version) return;
		version = next;
		changed();
	}

	function failed(reason: OutsideFailure) {
		if (connectedAt && Date.now() - connectedAt >= GOOD) wait = FIRST_WAIT;
		const pause = reason === "identity" || reason === "refused" ? LONGEST_WAIT : wait;
		wait = Math.min(wait * 2, LONGEST_WAIT);
		connectedAt = 0;
		failure = reason;
		timer = setTimeout(start, pause);
		changed();
	}
	function start() {
		let output = "";
		let over = false;
		const own = spawn(sshArguments(link, identity.files, socket));
		child = own;
		gone = new Promise((resolve) => {
			const end = (reason: () => OutsideFailure) => {
				if (over) return;
				over = true;
				child = null;
				resolve();
				if (!stopped) failed(reason());
			};
			own.once("error", (error: NodeJS.ErrnoException) => end(() => (error.code === "ENOENT" ? "no-ssh" : "unreachable")));
			own.once("exit", () => end(() => readFailure(output)));
		});
		// It has addresses, so it never goes to the log.
		own.stderr?.on("data", (part: Buffer) => {
			output = (output + part).slice(-TAIL);
			if (connectedAt || over || !output.includes("remote forward success")) return;
			connectedAt = Date.now();
			failure = null;
			output = "";
			changed();
			askedAt = Number.NEGATIVE_INFINITY;
			void askVersion();
		});
	}
	start();

	return {
		status: (): "connecting" | "connected" => (connectedAt ? "connected" : "connecting"),
		failure: () => failure,
		version: () => version,
		askVersion: () => void askVersion(),
		async stop() {
			stopped = true;
			clearTimeout(timer);
			const own = child;
			own?.kill();
			const force = setTimeout(() => own?.kill("SIGKILL"), 3000);
			await gone;
			clearTimeout(force);
			identity.remove();
		},
	};
}
