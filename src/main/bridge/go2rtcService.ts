import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import { app } from "electron";
import type { ResolvedCamera } from "@shared/camera.types";
import type { BridgeState, BridgeStatus } from "@shared/ipc.types";
import { deleteGo2rtcConfig, GO2RTC_HOST, GO2RTC_PORT, writeGo2rtcConfig } from "./go2rtcConfig";
import { forceKillWindows } from "./processUtils";

const READY_POLL_INTERVAL_MS = 300;
const READY_TIMEOUT_MS = 15000;
const STOP_GRACE_PERIOD_MS = 3000;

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

		const configPath = await writeGo2rtcConfig(cameras);
		const executable = go2rtcExecutablePath();

		this.child = spawn(executable, ["-c", configPath], {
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
			this.state = "ready";
		} catch (error) {
			this.state = "error";
			this.message = error instanceof Error ? error.message : String(error);
			throw error;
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

	async restart(cameras: ResolvedCamera[]): Promise<void> {
		await this.start(cameras);
	}

	async stop(): Promise<void> {
		const child = this.child;
		this.state = "stopped";
		this.child = null;

		if (!child || child.exitCode !== null) {
			await deleteGo2rtcConfig();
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

		await deleteGo2rtcConfig();
	}
}

export const go2rtcService = new Go2rtcService();
