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
const NO_SPACE = "Não há espaço em disco para baixar a versão nova.";
const NO_DOWNLOAD = "Não foi possível baixar. Verifique a internet e tente de novo.";
/** `origin`: nobody can prove where the file came from. `offline`: also any strange answer. */
export class DownloadFailure extends Error {
	constructor(readonly reason: "offline" | "origin" | "space") {
		super(reason);
	}
}
export interface Downloaded {
	file: string;
	sha256: string;
}
interface Options {
	repository: string;
	version: string;
	/** Of the file in the release. */
	name: string;
	/** Belongs to the updates only: emptied before and after a failure. */
	folder: string;
	signal: AbortSignal;
	/** From 0 to 1. */
	progress?(part: number): void;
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

/** Leaves the file in the folder only after its origin is confirmed. Also runs in the Node.js 18 of older systems. */
export async function downloadRelease(options: Options): Promise<Downloaded> {
	const { repository, version, name, folder, signal, progress, verify, request = fetch } = options;
	const base = `https://github.com/${repository}/releases/download/v${version}/`;
	const stop = new AbortController();
	const cancel = () => stop.abort();
	signal.addEventListener("abort", cancel);
	if (signal.aborted) cancel();
	const get = (name: string) =>
		request(base + name, { headers: { "User-Agent": "MyLocalCam" }, signal: stop.signal });
	let timer = setTimeout(() => stop.abort(), SILENCE);
	const alive = () => {
		clearTimeout(timer);
		timer = setTimeout(() => stop.abort(), SILENCE);
	};
	const clean = () => rm(folder, { recursive: true, force: true });
	try {
		const statement = await get(`MyLocalCam-${version}.sigstore.json`);
		// A file whose origin cannot be checked is never opened, so it is not downloaded either.
		if (statement.status === 404) throw new DownloadFailure("origin");
		if (!fromGithub(statement) || Number(statement.headers.get("content-length")) > MAX_ATTESTATION) throw new DownloadFailure("offline");
		const attestation: unknown = await statement.json();

		alive();
		const response = await get(name);
		const size = Number(response.headers.get("content-length"));
		if (!fromGithub(response) || !response.body || size > MAX_INSTALLER) throw new DownloadFailure("offline");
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
				if (length > MAX_INSTALLER) throw new DownloadFailure("offline");
				hash.update(chunk);
				await output.write(chunk);
				if (size) progress?.(Math.min(1, length / size));
			}
			await output.sync();
		} finally {
			await output.close();
		}
		if (size && length !== size) throw new DownloadFailure("offline");
		const sha256 = hash.digest("hex");
		try {
			verify(attestation, { name, sha256 });
		} catch {
			throw new DownloadFailure("origin");
		}
		return { file, sha256 };
	} catch (error) {
		await clean().catch(() => {});
		if (error instanceof DownloadFailure) throw error;
		throw new DownloadFailure((error as NodeJS.ErrnoException).code === "ENOSPC" ? "space" : "offline");
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", cancel);
	}
}

const REASONS = { origin: NO_ORIGIN, offline: NO_DOWNLOAD, space: NO_SPACE } as const;
export const downloadInstaller = (options: Omit<Options, "name">): Promise<Downloaded> =>
	downloadRelease({ ...options, name: `MyLocalCam-Setup-${options.version}.exe` }).catch((error: DownloadFailure) => {
		throw new Error(t(REASONS[error.reason]));
	});
