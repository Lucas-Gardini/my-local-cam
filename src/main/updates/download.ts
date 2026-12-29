import { t } from "@shared/i18n";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rm } from "node:fs/promises";
import path from "node:path";
import type { BuiltFile } from "./provenance";

const MAX_INSTALLER = 400 * 1024 * 1024;
const MAX_ATTESTATION = 1024 * 1024;
/** Without any data for this long, the connection is gone. */
const SILENCE = 30_000;
const NO_ORIGIN = "Não foi possível confirmar a origem do instalador, e ele não foi aberto. Baixe pela página do GitHub.";
const NO_DOWNLOAD = "Não foi possível baixar. Verifique a internet e tente de novo.";

export interface Downloaded {
	file: string;
	sha256: string;
}
interface Options {
	repository: string;
	version: string;
	/** Belongs to the updates only: emptied before and after a failure. */
	folder: string;
	signal: AbortSignal;
	/** From 0 to 1. */
	progress(part: number): void;
	verify(attestation: unknown, file: BuiltFile): void;
	request?(url: string, options: RequestInit): Promise<Response>;
}

export async function hashFile(file: string): Promise<string> {
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
	return hash.digest("hex");
}

/** GitHub sends the files of a release from another of its own addresses. */
function fromGithub(response: Response): boolean {
	if (!response.ok || !response.body) return false;
	const { protocol, hostname } = new URL(response.url);
	return protocol === "https:" && (hostname === "github.com" || hostname.endsWith(".githubusercontent.com"));
}

/** Leaves the installer in the folder only after its origin is confirmed. */
export async function downloadInstaller(options: Options): Promise<Downloaded> {
	const { repository, version, folder, signal, progress, verify, request = fetch } = options;
	const base = `https://github.com/${repository}/releases/download/v${version}/`;
	const quiet = new AbortController();
	const get = (name: string) =>
		request(base + name, { headers: { "User-Agent": "MyLocalCam" }, signal: AbortSignal.any([signal, quiet.signal]) });
	let timer = setTimeout(() => quiet.abort(), SILENCE);
	const alive = () => {
		clearTimeout(timer);
		timer = setTimeout(() => quiet.abort(), SILENCE);
	};
	const clean = () => rm(folder, { recursive: true, force: true });
	try {
		const statement = await get(`MyLocalCam-${version}.sigstore.json`);
		// The app never opens an installer whose origin it cannot check, so it does not download it either.
		if (statement.status === 404) throw new Error(t(NO_ORIGIN));
		if (!fromGithub(statement) || Number(statement.headers.get("content-length")) > MAX_ATTESTATION) throw new Error(t(NO_DOWNLOAD));
		const attestation: unknown = await statement.json();

		alive();
		const name = `MyLocalCam-Setup-${version}.exe`;
		const response = await get(name);
		const size = Number(response.headers.get("content-length"));
		if (!fromGithub(response) || !response.body || size > MAX_INSTALLER) throw new Error(t(NO_DOWNLOAD));
		await clean();
		await mkdir(folder, { recursive: true });
		const file = path.join(folder, name);
		const output = await open(file, "wx");
		const hash = createHash("sha256");
		let length = 0;
		try {
			for await (const chunk of response.body) {
				alive();
				length += chunk.length;
				if (length > MAX_INSTALLER) throw new Error(t(NO_DOWNLOAD));
				hash.update(chunk);
				await output.write(chunk);
				if (size) progress(Math.min(1, length / size));
			}
		} finally {
			await output.close();
		}
		if (size && length !== size) throw new Error(t(NO_DOWNLOAD));
		const sha256 = hash.digest("hex");
		try {
			verify(attestation, { name, sha256 });
		} catch {
			throw new Error(t(NO_ORIGIN));
		}
		return { file, sha256 };
	} catch (error) {
		await clean().catch(() => {});
		const { message, code } = error as NodeJS.ErrnoException;
		if (message === t(NO_ORIGIN)) throw error;
		throw new Error(code === "ENOSPC" ? t("Não há espaço em disco para baixar a versão nova.") : t(NO_DOWNLOAD));
	} finally {
		clearTimeout(timer);
	}
}
