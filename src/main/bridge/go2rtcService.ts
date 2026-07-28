import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { app } from "electron";
import type { ResolvedCamera } from "@shared/camera.types";
import type { BridgeState, BridgeStatus } from "@shared/ipc.types";
import { sanitizeSourceUrl } from "@shared/xmeye";
import {
	buildGo2rtcLaunchArguments,
	buildStreamRegistrations,
	deleteLegacyGo2rtcConfig,
	GO2RTC_HOST,
	GO2RTC_PORT,
} from "./go2rtcConfig";
import { forceKillWindows } from "./processUtils";

const READY_POLL_INTERVAL_MS = 300;
const READY_TIMEOUT_MS = 15000;
const STOP_GRACE_PERIOD_MS = 3000;
const PROBE_TIMEOUT_MS = 6000;

export interface ProbeResult {
	ok: boolean;
	message: string;
}

/** Replaces any raw occurrence of `rawSource` (which may embed credentials) in a go2rtc error string with its sanitized form. */
function sanitizeProbeMessage(message: string, rawSource: string): string {
	const sanitizedSource = sanitizeSourceUrl(rawSource);
	return message
		.split(rawSource)
		.join(sanitizedSource)
		.split(encodeURIComponent(rawSource))
		.join(encodeURIComponent(sanitizedSource))
		.replace(/\b(?:dvrip|rtsp):\/\/[^\s"'<>]+/gi, (source) => sanitizeSourceUrl(source));
}

function sanitizeBridgeMessage(message: string, cameras: ResolvedCamera[]): string {
	let sanitized = message;
	for (const camera of cameras) {
		sanitized = sanitizeProbeMessage(sanitized, camera.lowSource);
		sanitized = sanitizeProbeMessage(sanitized, camera.highSource);
	}
	return sanitized;
}

function go2rtcExecutablePath(): string {
	return app.isPackaged
		? join(process.resourcesPath, "go2rtc", "go2rtc.exe")
		: join(process.cwd(), "resources", "go2rtc", "go2rtc.exe");
}

export function go2rtcBaseUrl(): string {
	return `http://${GO2RTC_HOST}:${GO2RTC_PORT}`;
}

class Go2rtcService {
	private child: ChildProcess | null = null;
	private state: BridgeState = "stopped";
	private message: string | undefined;

	getStatus(): BridgeStatus {
		return { state: this.state, baseUrl: go2rtcBaseUrl(), message: this.message };
	}

	async start(cameras: ResolvedCamera[]): Promise<void> {
		if (this.child) {
			await this.stop();
		}

		this.state = "starting";
		this.message = undefined;

		await deleteLegacyGo2rtcConfig();
		const executable = go2rtcExecutablePath();

		this.child = spawn(executable, buildGo2rtcLaunchArguments(), {
			windowsHide: true,
			stdio: ["ignore", "pipe", "pipe"],
		});

		this.child.on("exit", (code) => {
			if (this.state !== "stopped") {
				this.state = "error";
				this.message = `go2rtc encerrou inesperadamente (código ${code ?? "desconhecido"}).`;
			}
			this.child = null;
		});

		try {
			await this.waitUntilReady();
			await this.waitUntilSchemesReady(cameras);
			await this.registerStreams(cameras);
			this.state = "ready";
		} catch (error) {
			const rawMessage = error instanceof Error ? error.message : String(error);
			const safeMessage = sanitizeBridgeMessage(rawMessage, cameras);
			await this.stop();
			this.state = "error";
			this.message = safeMessage;
			throw new Error(safeMessage);
		}
	}

	private async waitUntilReady(): Promise<void> {
		const deadline = Date.now() + READY_TIMEOUT_MS;
		while (Date.now() < deadline) {
			try {
				const response = await fetch(`${go2rtcBaseUrl()}/api`, { signal: AbortSignal.timeout(1000) });
				if (response.ok) return;
			} catch {
				// go2rtc not accepting connections yet — keep polling.
			}
			await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
		}
		throw new Error("go2rtc não respondeu em 127.0.0.1:1984 dentro do tempo esperado.");
	}

	private async waitUntilSchemesReady(cameras: ResolvedCamera[]): Promise<void> {
		const required = new Set(
			cameras
				.flatMap((camera) => [camera.lowSource, camera.highSource])
				.map((source) => source.match(/^([a-z][a-z\d+.-]*):/i)?.[1]?.toLowerCase())
				.filter((scheme): scheme is string => Boolean(scheme)),
		);
		if (required.size === 0) return;

		const deadline = Date.now() + READY_TIMEOUT_MS;
		while (Date.now() < deadline) {
			try {
				const response = await fetch(`${go2rtcBaseUrl()}/api/schemes`, {
					signal: AbortSignal.timeout(1000),
				});
				if (response.ok) {
					const schemes: unknown = await response.json();
					if (
						Array.isArray(schemes) &&
						[...required].every((scheme) => schemes.includes(scheme))
					) {
						return;
					}
				}
			} catch {
				// The API starts before all source modules are registered.
			}
			await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
		}

		throw new Error(
			`O bridge local não carregou os protocolos necessários: ${[...required].join(", ")}.`,
		);
	}

	private async registerStreams(cameras: ResolvedCamera[]): Promise<void> {
		const base = go2rtcBaseUrl();
		const streams = buildStreamRegistrations(base, cameras);

		// Registration only begins after waitUntilReady. go2rtc can answer 400
		// while still applying a PUT when it cannot persist an inline config, so
		// the final GET is the authoritative verification.
		// go2rtc applies a PUT before attempting to persist it. Those internal
		// updates race when several requests arrive together and can overwrite
		// one another, so register deterministically in sequence.
		for (const [index, { name, url }] of streams.entries()) {
			const putResponse = await fetch(url, {
				method: "PUT",
				signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
			});
			const verification = await fetch(`${base}/api/streams`, {
				signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
			});
			if (!verification.ok) {
				throw new Error(
					`Não foi possível confirmar o stream ${index + 1} de ${streams.length} no bridge local.`,
				);
			}
			const registered: unknown = await verification.json();
			const registeredCount =
				typeof registered === "object" && registered !== null
					? Object.keys(registered).length
					: 0;
			const wasRegistered =
				typeof registered === "object" && registered !== null && name in registered;
			if (!wasRegistered) {
				const detail = (await putResponse.text()).trim();
				throw new Error(
					`O bridge local rejeitou o stream ${index + 1} de ${streams.length} (HTTP ${putResponse.status}, ${registeredCount} registrado(s))${detail ? `: ${detail}` : "."}`,
				);
			}
		}

		if (streams.length === 0) return;
		const response = await fetch(`${base}/api/streams`, {
			signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
		});
		if (!response.ok) {
			throw new Error("Não foi possível confirmar os streams no bridge local.");
		}
		const registered: unknown = await response.json();
		if (
			typeof registered !== "object" ||
			registered === null ||
			streams.some(({ name }) => !(name in registered))
		) {
			throw new Error("O bridge local não registrou todos os streams solicitados.");
		}
	}

	async restart(cameras: ResolvedCamera[]): Promise<void> {
		await this.start(cameras);
	}

	/**
	 * Attempts a real connection to `source` using the already-running go2rtc
	 * instance — registers a throwaway stream, forces a connect via
	 * `/api/preload` (which unlike a plain stream registration blocks until
	 * the producer actually connects or fails), then always removes the
	 * temporary stream again. Never spawns a second go2rtc process.
	 */
	async probe(source: string): Promise<ProbeResult> {
		if (this.state !== "ready") {
			return { ok: false, message: "O bridge go2rtc ainda não está pronto para testar conexões." };
		}

		const base = go2rtcBaseUrl();
		const name = `probe_${randomBytes(4).toString("hex")}`;

		try {
			// go2rtc's PUT /api/streams reliably registers the stream even when
			// it answers with an unrelated 400 (observed: it also tries to persist
			// the change back to the loaded config file and that step can fail
			// noisily on its own) — so registration success/failure isn't judged
			// from this response. /api/preload is what actually connects, and its
			// response is what's authoritative below.
			await fetch(
				`${base}/api/streams?name=${encodeURIComponent(name)}&src=${encodeURIComponent(source)}`,
				{ method: "PUT", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) },
			);

			const connected = await fetch(`${base}/api/preload?src=${encodeURIComponent(name)}`, {
				method: "PUT",
				signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
			});
			if (!connected.ok) {
				return { ok: false, message: sanitizeProbeMessage(await connected.text(), source) };
			}

			return { ok: true, message: "Conexão estabelecida." };
		} catch (error) {
			const text = error instanceof Error ? error.message : String(error);
			return { ok: false, message: sanitizeProbeMessage(text, source) };
		} finally {
			await fetch(`${base}/api/streams?src=${encodeURIComponent(name)}`, {
				method: "DELETE",
				signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
			}).catch(() => {});
		}
	}

	async stop(): Promise<void> {
		const child = this.child;
		this.state = "stopped";
		this.child = null;

		if (!child || child.exitCode !== null) {
			await deleteLegacyGo2rtcConfig();
			return;
		}

		await new Promise<void>((resolve) => {
			const timeout = setTimeout(() => {
				if (child.pid) forceKillWindows(child.pid);
				resolve();
			}, STOP_GRACE_PERIOD_MS);

			child.once("exit", () => {
				clearTimeout(timeout);
				resolve();
			});

			child.kill();
		});

		await deleteLegacyGo2rtcConfig();
	}
}

export const go2rtcService = new Go2rtcService();
