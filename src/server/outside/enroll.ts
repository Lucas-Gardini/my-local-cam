import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { t, type Text } from "@shared/i18n";
import type { OutsideFailure } from "@shared/outside.types";
import type { BridgeCode } from "./code";
import { commandArguments, readFailure, writeIdentity } from "./tunnel";

const LIMIT = 20_000;
const REASONS: Record<OutsideFailure, Text> = {
	unreachable: "A VPS não respondeu. Confira se ela está ligada e tente de novo.",
	identity: "Quem respondeu não é a VPS do código. Nada foi enviado.",
	refused: "Este código já foi usado ou venceu. Gere outro na VPS.",
	busy: "A VPS não respondeu. Confira se ela está ligada e tente de novo.",
	"no-ssh": "Falta o programa ssh no servidor.",
};

/** The private part never leaves this computer. */
export async function createKey(folder: string): Promise<{ key: string; publicKey: string }> {
	const own = await mkdtemp(path.join(folder, "chave-"));
	const file = path.join(own, "nova");
	try {
		await promisify(execFile)("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "", "-f", file]);
		const [type, body] = (await readFile(`${file}.pub`, "utf8")).split(/\s/);
		return { key: await readFile(file, "utf8"), publicKey: `${type} ${body}` };
	} catch (error) {
		throw (error as NodeJS.ErrnoException).code === "ENOENT" ? new Error(t(REASONS["no-ssh"])) : error;
	} finally {
		await rm(own, { recursive: true, force: true });
	}
}

/** Runs the only command that this key has in the other side. */
export const askOther = (args: string[]): Promise<{ code: number | null; output: string }> =>
	new Promise((resolve) => {
		const child = execFile("ssh", args, { timeout: LIMIT, maxBuffer: 1000, windowsHide: true }, (_error, output) => resolve({ code: child.exitCode, output }));
		child.stdin?.end();
	});

/** Sends the definitive key with the temporary one, which stops working. */
export async function enroll(code: BridgeCode, publicKey: string, folder: string): Promise<void> {
	const identity = writeIdentity(code, folder, "vinculo");
	try {
		await new Promise<void>((resolve, reject) => {
			const child = spawn("ssh", commandArguments(code, identity.files), { stdio: ["pipe", "pipe", "pipe"], timeout: LIMIT, windowsHide: true });
			let answer = "";
			let output = "";
			const refuse = (reason: OutsideFailure) => reject(new Error(t(REASONS[reason])));
			child.stdout.on("data", (part) => {
				answer = (answer + part).slice(0, 100);
			});
			child.stderr.on("data", (part) => {
				output = (output + part).slice(-4096);
			});
			child.stdin.on("error", () => {});
			child.once("error", (error: NodeJS.ErrnoException) => refuse(error.code === "ENOENT" ? "no-ssh" : "unreachable"));
			child.once("close", () => (answer.trim() === "linked" ? resolve() : refuse(readFailure(output))));
			child.stdin.end(`${publicKey}\n`);
		});
	} finally {
		identity.remove();
	}
}
