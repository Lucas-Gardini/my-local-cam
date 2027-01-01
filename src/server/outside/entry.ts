import { once } from "node:events";
import { chmod, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { HEADERS } from "../../main/remote/server";
import { addressOf } from "../control";

const page = (language: string, title: string, text: string) =>
	`<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><p>${text}</p></html>`;
const PORTUGUESE = page("pt-BR", "Acesso restrito", "O acesso a esta página é liberado em casa.");
const ENGLISH = page("en", "Restricted access", "Access to this page is granted at home.");

/** Who comes from the internet enters here, never by the door of the local network. Nothing else may be reached. */
export function createEntry({ name }: { name: string }) {
	const server = createServer((request, response) => {
		const send = (status: number, body = "") => {
			response.writeHead(status, { ...HEADERS, "Content-Type": "text/html; charset=utf-8", Vary: "Accept-Language" });
			response.end(request.method === "HEAD" ? "" : body);
		};
		if (request.headers.host?.toLowerCase() !== name) return send(421);
		if (request.url?.split("?")[0] !== "/") return send(404);
		if (request.method !== "GET" && request.method !== "HEAD") return send(405);
		send(200, /^pt\b/i.test(request.headers["accept-language"] ?? "pt") ? PORTUGUESE : ENGLISH);
	});
	server.maxConnections = 100;
	server.headersTimeout = 10_000;
	server.requestTimeout = 10_000;

	return {
		async listen(socket: string): Promise<void> {
			if (process.platform !== "win32") await rm(socket, { force: true });
			// Its folder is already closed to others. Changing the umask would reach the files being recorded.
			server.listen(addressOf(socket));
			await once(server, "listening");
			if (process.platform !== "win32") await chmod(socket, 0o600);
			server.on("error", () => {});
		},
		async close(): Promise<void> {
			if (!server.listening) return;
			await new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			});
		},
	};
}
