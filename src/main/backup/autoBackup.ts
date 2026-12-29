import { t } from "@shared/i18n";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { AUTO_BACKUP_KEEP } from "@shared/autoBackup";

const DAY = 24 * 60 * 60_000;

export interface StoredAutoBackup {
	folder: string;
	/** Tells the copies of this computer from the ones of another in the same folder. */
	id: string;
	/** Password and digest of the last copy, both in the vault of the system. */
	secret: string;
	lastAt?: number;
}
interface Secret {
	password: string;
	digest?: string;
}
interface Dependencies {
	read(): StoredAutoBackup | undefined;
	write(value: StoredAutoBackup | undefined): void;
	vault: { encrypt(text: string): string; decrypt(text: string): string };
	/** Everything a backup holds, without the time. */
	contents(): string;
	/** Never returns readable text. */
	seal(contents: string, password: string): Promise<string>;
	files: {
		exists(folder: string): Promise<boolean>;
		/** All or nothing. */
		write(file: string, text: string): Promise<void>;
		list(folder: string): Promise<string[]>;
		remove(file: string): Promise<void>;
	};
	/** Locked, the app does not touch the data of the cameras. */
	isLocked(): boolean;
	changed(): void;
	now?(): Date;
}

const two = (value: number) => String(value).padStart(2, "0");
const digestOf = (text: string) => createHash("sha256").update(text).digest("hex");
export const NO_FOLDER = "A pasta do backup não está disponível. Conecte o disco ou escolha outra pasta.";
const NOT_WRITTEN = "Não foi possível gravar na pasta do backup.";
const NO_PASSWORD = "O sistema não devolveu a senha do backup. Desligue e ative de novo.";

function fileName(id: string, date: Date) {
	const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
	return `mylocalcam-auto-${id}-${day}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}.json`;
}

export function createAutoBackup(deps: Dependencies) {
	const { read, write, vault, contents, seal, files, isLocked, changed, now = () => new Date() } = deps;
	let problem: string | null = null;
	let running: Promise<void> | null = null;

	function setProblem(next: string | null) {
		if (next === problem) return;
		problem = next;
		changed();
	}
	const secretOf = (stored: StoredAutoBackup): Secret | null => {
		try {
			return JSON.parse(vault.decrypt(stored.secret)) as Secret;
		} catch {
			return null;
		}
	};

	/** Only the copies made here by this app: the folder may have anything else. */
	async function prune({ folder, id }: StoredAutoBackup) {
		const own = new RegExp(`^mylocalcam-auto-${id}-\\d{4}-\\d\\d-\\d\\d-\\d{6}\\.json$`);
		const copies = (await files.list(folder)).filter((name) => own.test(name)).sort();
		for (const name of copies.slice(0, -AUTO_BACKUP_KEEP)) await files.remove(path.join(folder, name));
	}

	async function copy(forced: boolean) {
		const stored = read();
		if (!stored || isLocked()) return;
		if (!(await files.exists(stored.folder))) return setProblem(t(NO_FOLDER));
		const secret = secretOf(stored);
		if (!secret) return setProblem(t(NO_PASSWORD));
		const date = now();
		const text = contents();
		const digest = digestOf(text);
		// A clock set back must not stop the copies.
		const elapsed = stored.lastAt === undefined ? DAY : Math.abs(date.getTime() - stored.lastAt);
		const due = problem === NOT_WRITTEN || (digest !== secret.digest && elapsed >= DAY);
		if (!forced && !due) {
			if (problem === t(NO_FOLDER)) setProblem(null);
			return;
		}
		try {
			await files.write(path.join(stored.folder, fileName(stored.id, date)), await seal(text, secret.password));
		} catch {
			return setProblem(t(NOT_WRITTEN));
		}
		// It may have been turned off or changed in the meantime.
		if (read()?.secret !== stored.secret || read()?.folder !== stored.folder) return;
		write({ ...stored, lastAt: date.getTime(), secret: vault.encrypt(JSON.stringify({ ...secret, digest })) });
		problem = null;
		changed();
		await prune(stored).catch(() => {});
	}

	/** One at a time. A request by hand waits for the one going on and then makes its own. */
	async function run(forced: boolean) {
		while (running) {
			await running;
			if (!forced) return;
		}
		running = copy(forced).finally(() => {
			running = null;
		});
		await running;
	}

	return {
		state() {
			const stored = read();
			return { on: !!stored, folder: stored?.folder ?? null, lastAt: stored?.lastAt ?? null, problem: stored ? problem : null };
		},
		tick: () => run(false),
		runNow: () => run(true),
		async enable(folder: string, password: string) {
			if (password.length < 10) throw new Error(t("Use pelo menos 10 caracteres."));
			problem = null;
			write({ folder, id: randomBytes(3).toString("hex"), secret: vault.encrypt(JSON.stringify({ password })) });
			changed();
			await run(true);
		},
		async moveTo(folder: string) {
			const stored = read();
			if (!stored) return;
			const secret = secretOf(stored);
			if (!secret) return setProblem(t(NO_PASSWORD));
			problem = null;
			// The new folder still has no copy.
			write({ folder, id: stored.id, secret: vault.encrypt(JSON.stringify({ password: secret.password })) });
			changed();
			await run(true);
		},
		disable() {
			problem = null;
			write(undefined);
			changed();
		},
	};
}
