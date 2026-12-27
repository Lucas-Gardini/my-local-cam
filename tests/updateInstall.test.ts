import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadInstaller } from "../src/main/updates/download";
import { createInstaller } from "../src/main/updates/installer";
import { canReplaceItself } from "../src/main/updates/selfInstall";
import { type Origin, verifyProvenance } from "../src/main/updates/provenance";
import attestation from "./fixtures/attestation.json";

/** A real attestation of the GitHub CLI, which is built the same way. */
const origin: Origin = {
	workflow: "https://github.com/cli/cli/.github/workflows/deployment.yml@refs/heads/trunk",
	repositoryId: 212613049,
};
const name = "gh_2.108.0_windows_amd64.zip";
const sha256 = "fbf16c540c4c167fd0b55da15e52cd62ee47a36bdb54e3092583699eff301ef7";

describe("origem do arquivo", () => {
	it("aceita só o arquivo exato, com o nome exato", () => {
		expect(() => verifyProvenance(attestation, { name, sha256 }, origin)).not.toThrow();
		expect(() => verifyProvenance(attestation, { name, sha256: sha256.replace("f", "0") }, origin)).toThrow();
		// The name carries the version: an older installer cannot pass as the new one.
		expect(() => verifyProvenance(attestation, { name: name.replace("2.108", "2.109"), sha256 }, origin)).toThrow();
	});
	it("recusa outro repositório, outro workflow e outro ramo", () => {
		for (const workflow of [
			origin.workflow.replace("cli/cli", "cli/cl."),
			origin.workflow.replace("deployment", "outro"),
			origin.workflow.replace("trunk", "desvio"),
			origin.workflow.slice(0, -1),
			"",
		])
			expect(() => verifyProvenance(attestation, { name, sha256 }, { ...origin, workflow })).toThrow();
		expect(() => verifyProvenance(attestation, { name, sha256 }, { ...origin, repositoryId: 1 })).toThrow();
	});
	it("recusa o atestado alterado", () => {
		const payload = JSON.parse(Buffer.from(attestation.dsseEnvelope.payload, "base64").toString());
		payload.subject = [{ name, digest: { sha256: "0".repeat(64) } }];
		const forged = {
			...attestation,
			dsseEnvelope: { ...attestation.dsseEnvelope, payload: Buffer.from(JSON.stringify(payload)).toString("base64") },
		};
		expect(() => verifyProvenance(forged, { name, sha256: "0".repeat(64) }, origin)).toThrow();
		for (const nothing of [{}, null, "texto", []]) expect(() => verifyProvenance(nothing, { name, sha256 }, origin)).toThrow();
	});
});

let folder: string;
beforeEach(async () => {
	folder = path.join(await mkdtemp(path.join(tmpdir(), "mylocalcam-atualizar-")), "baixado");
});
afterEach(() => rm(path.dirname(folder), { recursive: true }));

const content = Buffer.from("instalador novo".repeat(1000));
const digest = createHash("sha256").update(content).digest("hex");
const page = "https://github.com/dono/app/releases/download/v1.2.3/";
function answer(body: Uint8Array | string, url: string, headers = {}) {
	const response = new Response(body as BodyInit, { headers });
	Object.defineProperty(response, "url", { value: url });
	return response;
}
const files = "https://release-assets.githubusercontent.com/x";
const setup = (options: { installer?: (options: RequestInit) => Response; verify?: () => void } = {}) => {
	const request = vi.fn(async (url: string, init: RequestInit) =>
		url.endsWith(".sigstore.json")
			? answer("{}", files)
			: (options.installer?.(init) ?? answer(content, files, { "content-length": String(content.length) })),
	);
	const verify = vi.fn(options.verify ?? (() => {}));
	const progress = vi.fn();
	const run = (signal = new AbortController().signal) =>
		downloadInstaller({ repository: "dono/app", version: "1.2.3", folder, signal, progress, request, verify });
	return { request, verify, progress, run };
};

describe("download", () => {
	it("baixa da release certa, mostra o andamento e confere a origem", async () => {
		const { request, verify, progress, run } = setup();
		const result = await run();
		expect(request.mock.calls.map(([url]) => url)).toEqual([
			`${page}MyLocalCam-1.2.3.sigstore.json`,
			`${page}MyLocalCam-Setup-1.2.3.exe`,
		]);
		expect(verify).toHaveBeenCalledWith({}, { name: "MyLocalCam-Setup-1.2.3.exe", sha256: digest });
		expect(progress).toHaveBeenLastCalledWith(1);
		expect(result.sha256).toBe(digest);
		expect(await readFile(result.file)).toEqual(content);
	});
	it("não deixa nada no disco quando a origem não confere", async () => {
		const { run } = setup({
			verify() {
				throw new Error("outro");
			},
		});
		await expect(run()).rejects.toThrow(/origem/);
		expect(await readdir(path.dirname(folder))).toEqual([]);
	});
	it("não baixa o instalador de uma versão sem atestado", async () => {
		const { request, run } = setup();
		request.mockResolvedValueOnce(new Response("", { status: 404 }));
		await expect(run()).rejects.toThrow(/origem/);
		expect(request).toHaveBeenCalledOnce();
	});
	it("recusa outro servidor, arquivo incompleto e arquivo grande demais", async () => {
		for (const installer of [
			() => answer(content, "https://exemplo.invalid/x"),
			() => answer(content, "http://github.com/x"),
			() => answer(content, files, { "content-length": String(content.length + 1) }),
			() => answer(content, files, { "content-length": String(2 ** 40) }),
		]) {
			const { verify, run } = setup({ installer });
			await expect(run()).rejects.toThrow();
			expect(verify).not.toHaveBeenCalled();
		}
		expect(await readdir(path.dirname(folder))).toEqual([]);
	});
	it("cancelar apaga o que já tinha baixado", async () => {
		const stop = new AbortController();
		const { run } = setup({
			installer: ({ signal }) =>
				answer(
					new ReadableStream({
						start(controller) {
							controller.enqueue(content);
							signal?.addEventListener("abort", () => controller.error(new Error("abortado")));
							setTimeout(() => stop.abort(), 30);
						},
					}) as unknown as Uint8Array,
					files,
				),
		});
		await expect(run(stop.signal)).rejects.toThrow();
		expect(await readdir(path.dirname(folder))).toEqual([]);
	});
});

describe("instalação", () => {
	function machine(overrides = {}) {
		const file = path.join(path.dirname(folder), "setup.exe");
		const steps: string[] = [];
		const dependencies = {
			possible: () => true,
			latest: () => "1.2.3" as string | null,
			download: vi.fn(async (_version: string, _signal: AbortSignal, progress: (part: number) => void) => {
				progress(0.5);
				return { file, sha256: digest };
			}),
			changed: vi.fn(),
			stopApp: async () => void steps.push("fechou"),
			run: async (_file: string) => void steps.push("instalou"),
			reopen: () => void steps.push("reabriu"),
			exit: () => void steps.push("saiu"),
			...overrides,
		};
		return { installer: createInstaller(dependencies), dependencies, steps, file };
	}

	it("só baixa e só instala quando pedem, nessa ordem", async () => {
		const { installer, dependencies, steps, file } = machine();
		await writeFile(file, content);
		expect(installer.state()).toEqual({ state: "idle" });
		await expect(installer.install()).rejects.toThrow();
		expect(dependencies.download).not.toHaveBeenCalled();
		const running = installer.download();
		expect(installer.state()).toEqual({ state: "downloading", progress: 0.5 });
		await Promise.all([running, installer.download()]);
		expect(dependencies.download).toHaveBeenCalledOnce();
		expect(installer.state()).toEqual({ state: "ready" });
		expect(steps).toEqual([]);
		await installer.install();
		expect(steps).toEqual(["fechou", "instalou", "saiu"]);
	});
	it("não executa um arquivo trocado depois do download, e o app continua aberto", async () => {
		const { installer, steps, file } = machine();
		await writeFile(file, "outra coisa");
		await installer.download();
		await expect(installer.install()).rejects.toThrow();
		expect(steps).toEqual([]);
		expect(installer.state()).toMatchObject({ state: "failed" });
	});
	it("reabre a versão atual quando o Windows não deixa abrir o instalador", async () => {
		const { installer, steps, file } = machine({
			run: async () => {
				throw new Error("EACCES");
			},
		});
		await writeFile(file, content);
		await installer.download();
		await installer.install();
		expect(steps).toEqual(["fechou", "reabriu", "saiu"]);
	});
	it("mostra a falha, deixa tentar de novo e cancela sem reclamar", async () => {
		const download = vi.fn();
		const { installer } = machine({ download });
		download.mockRejectedValueOnce(new Error("Sem internet."));
		await installer.download();
		expect(installer.state()).toEqual({ state: "failed", message: "Sem internet." });
		download.mockImplementationOnce(
			(_: string, signal: AbortSignal) =>
				new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("abortado")))),
		);
		const running = installer.download();
		installer.cancel();
		await running;
		expect(installer.state()).toEqual({ state: "idle" });
	});
	it("onde não dá para instalar, só o link", async () => {
		const { installer, dependencies } = machine({ possible: () => false });
		expect(installer.state()).toEqual({ state: "unavailable" });
		await installer.download();
		expect(dependencies.download).not.toHaveBeenCalled();
	});
});

it("só se substitui na cópia instalada, em uma pasta que o usuário pode mudar", async () => {
	const place = path.dirname(folder);
	const executable = path.join(place, "MyLocalCam.exe");
	expect(canReplaceItself(executable, "win32")).toBe(false);
	await writeFile(path.join(place, "Uninstall MyLocalCam.exe"), "");
	expect(canReplaceItself(executable, "win32")).toBe(true);
	expect(canReplaceItself(executable, "linux")).toBe(false);
	expect(await readdir(place)).toEqual(["Uninstall MyLocalCam.exe"]);
});
