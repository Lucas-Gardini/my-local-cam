import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { addressOf } from "../src/server/control";
import { createEntry } from "../src/server/outside/entry";

const NAME = "cameras.exemplo.com";
let folder: string;
let socket: string;
let entry: ReturnType<typeof createEntry>;
beforeEach(async () => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-entrada-"));
	socket = path.join(folder, "fora.sock");
	entry = createEntry({ name: NAME });
	await entry.listen(socket);
});
afterEach(async () => {
	await entry.close();
	rmSync(folder, { recursive: true });
});
function get(url: string, { method = "GET", host = NAME, language = "pt-BR" } = {}) {
	return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
		const sent = request({ socketPath: addressOf(socket), path: url, method, headers: { Host: host, "Accept-Language": language } }, (response) => {
			let body = "";
			response.on("data", (part) => {
				body += part;
			});
			response.on("end", () => resolve({ status: response.statusCode ?? 0, body, headers: response.headers }));
		});
		sent.on("error", reject);
		sent.end();
	});
}

it("only says where the access comes from", async () => {
	const { status, body, headers } = await get("/");
	expect(status).toBe(200);
	expect(body).toContain("O acesso a esta página é liberado em casa.");
	expect(body).not.toMatch(/mylocalcam|câmera|camera|aparelho/i);
	expect(headers["content-security-policy"]).toContain("default-src 'none'");
	expect(headers["x-frame-options"]).toBe("DENY");
});
it("speaks the language of the browser", async () => {
	const { body } = await get("/", { language: "en-US,en;q=0.9" });
	expect(body).toContain("Access to this page is granted at home.");
	expect(body).toContain('lang="en"');
});
it.each(["outro.exemplo.com", "127.0.0.1", "cameras.exemplo.com.outro.com"])("does not answer as %s", async (host) => {
	expect((await get("/", { host })).status).toBe(421);
});
it("has nothing else", async () => {
	expect((await get("/", { method: "POST" })).status).toBe(405);
	for (const url of ["/api/state", "/ws", "/gravacao", "/../etc/passwd", "//x"]) expect((await get(url)).status).toBe(404);
});
it("opens again over what a power failure left", async () => {
	await entry.close();
	await entry.listen(socket);
	expect((await get("/")).status).toBe(200);
});
