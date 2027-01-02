import { lstatSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import net from "node:net";

/** A whole backup fits. */
const MAX = 64 * 1024 * 1024;
export type Commands = Record<string, (args: unknown[]) => Promise<unknown>>;

/** Windows, used only to develop, has no sockets in files. */
export const addressOf = (file: string) => (process.platform === "win32" ? `\\\\.\\pipe\\${file.replace(/[^\w.-]/g, "_")}` : file);

/** Without connecting: for systemd, a connection is a request. */
export function isListening(file: string): boolean {
	try {
		if (process.platform === "win32") return readdirSync("//./pipe/").includes(addressOf(file).slice(9));
		return lstatSync(file).isSocket();
	} catch {
		return false;
	}
}

/** One line of JSON. */
function receive(socket: net.Socket): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const parts: Buffer[] = [];
		let size = 0;
		socket.on("data", (chunk) => {
			parts.push(chunk);
			size += chunk.length;
			if (size > MAX) reject(new Error("Request is too large."));
			if (!chunk.includes(10)) return;
			try {
				resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
			} catch (error) {
				reject(error);
			}
		});
		socket.once("close", () => reject(new Error("The service closed the connection.")));
	});
}

/** How the commands typed by SSH reach the service. The system only lets its own user and root open the file. */
export async function openControl(file: string, commands: Commands) {
	if (process.platform !== "win32") await rm(file, { force: true });
	const server = net.createServer(async (socket) => {
		socket.on("error", () => {});
		let answer: object;
		try {
			const { command, args } = (await receive(socket)) as { command: string; args: unknown[] };
			if (!Object.hasOwn(commands, command)) throw new Error(`Unknown command: ${command}.`);
			answer = { result: (await commands[command](args)) ?? null };
		} catch (error) {
			answer = { error: (error as Error).message };
		}
		socket.end(`${JSON.stringify(answer)}\n`);
	});
	const mask = process.umask(0o177);
	try {
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(addressOf(file), resolve);
		});
	} finally {
		process.umask(mask);
	}
	return { close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

export async function ask<T = unknown>(file: string, command: string, args: unknown[]): Promise<T> {
	const socket = net.connect(addressOf(file));
	await new Promise<void>((resolve, reject) => {
		socket.once("connect", resolve);
		socket.once("error", (error: NodeJS.ErrnoException) =>
			reject(new Error(error.code === "EACCES" ? "Permission denied. Run the command with sudo." : "The service is not running. See: systemctl status mylocalcam-server")),
		);
	});
	socket.write(`${JSON.stringify({ command, args })}\n`);
	const { result, error } = (await receive(socket)) as { result: T; error?: string };
	if (error) throw new Error(error);
	return result;
}
