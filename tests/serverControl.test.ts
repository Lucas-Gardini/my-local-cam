import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ask, openControl } from "../src/server/control";
import { formatState, parseArguments } from "../src/server/cli";
import type { ServiceState } from "../src/server/service";

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-controle-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

it("answers the commands of who runs the server", async () => {
	const file = path.join(folder, "controle.sock");
	const control = await openControl(file, {
		soma: async ([a, b]) => Number(a) + Number(b),
		erro: async () => {
			throw new Error("Não deu certo.");
		},
	});
	expect(await ask(file, "soma", [2, 3])).toBe(5);
	await expect(ask(file, "erro", [])).rejects.toThrow("Não deu certo.");
	await expect(ask(file, "constructor", [])).rejects.toThrow(/desconhecido/);
	// A power failure leaves the old socket behind.
	await control.close();
	const again = await openControl(file, { soma: async () => 1 });
	expect(await ask(file, "soma", [])).toBe(1);
	await again.close();
	await expect(ask(file, "soma", [])).rejects.toThrow(/serviço/);
});

it("reads what was typed", () => {
	expect(parseArguments(["disco", "adicionar", "/srv/mylocalcam/hd", "--limite", "40GB"])).toEqual({ words: ["disco", "adicionar", "/srv/mylocalcam/hd"], options: { limite: "40GB" } });
	expect(parseArguments(["importar", "a.json", "--sim"])).toEqual({ words: ["importar", "a.json"], options: { sim: true } });
	expect(() => parseArguments(["camera", "x", "--disco"])).toThrow(/--disco/);
	expect(() => parseArguments(["camera", "x", "--errada", "1"])).toThrow(/--errada/);
});

it("shows the state for a person to read", () => {
	const now = new Date(2026, 11, 31, 12).getTime();
	const state: ServiceState = {
		version: "1.2.3",
		bridge: "ready",
		warnings: [{ kind: "camera", name: "Garagem", reason: "unavailable" }],
		disks: [
			{ id: "1", name: "hd", folder: "/srv/mylocalcam/hd", limit: null, reserve: false, capacity: 500 * 1024 ** 3, problem: null, since: now, space: { free: 100 * 1024 ** 3, total: 500 * 1024 ** 3 }, stuck: false, full: false, used: 380 * 1024 ** 3 },
			{ id: "2", name: "velho", folder: "/srv/mylocalcam/velho", limit: null, reserve: true, capacity: 1, problem: "O disco não está montado.", since: now, space: null, stuck: false, full: false, used: 0 },
		],
		cameras: [
			{ id: "p", name: "Portão", status: "recording", since: now, reason: null, until: null, disk: "hd", video: "avc1", audio: "fLaC", lastFailure: { at: now - 3_600_000, reason: "timeout" }, oldest: now - 4.6 * 86_400_000, chosenDisk: null, sound: true },
			{ id: "g", name: "Garagem", status: "refused", since: now, reason: "authentication", until: now + 60_000, disk: null, video: null, audio: null, lastFailure: null, oldest: null, chosenDisk: "hd", sound: false },
		],
	};
	const text = formatState(state, now);
	expect(text).toMatch(/Portão.*gravando em hd.*com som.*4 dias/);
	expect(text).toMatch(/Portão[^]*última falha: 31\/12 11:00, a câmera parou de responder/);
	expect(text).toMatch(/Garagem.*senha recusada.*12:01/);
	expect(text).toMatch(/hd.*380 GB.*100 GB livres/);
	expect(text).toMatch(/velho.*reserva.*não está montado/);
	expect(text).toMatch(/Atenção[^]*Garagem não está gravando/);
});
