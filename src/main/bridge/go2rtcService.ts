import { t, type Text } from "@shared/i18n";
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { delimiter } from "node:path";
import { createInterface } from "node:readline";
import type { ResolvedCamera, TestPicture, UsbCaptureStatus } from "@shared/camera.types";
import type { BridgeState, BridgeStatus } from "@shared/ipc.types";
import { classifyFailure, type FailureReason } from "@shared/streamFailure";
import { isUsbAddress } from "@shared/usb";
import {
	FFMPEG_INSTALL_HINT,
	getCachedUsbMode,
	getFfmpegDir,
	getUsbCaptureStatus as detectUsbCaptureStatus,
	resolveRuntimeSource,
} from "../cameras/ffmpeg";
import {
	buildGo2rtcLaunchArguments,
	buildStreamRegistrations,
	deleteLegacyGo2rtcConfig,
	GO2RTC_HOST,
	GO2RTC_PORT,
} from "./go2rtcConfig";
import { go2rtcExecutablePath } from "./go2rtcPath";
import { host } from "../host";
import { forceKill } from "./processUtils";

const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000];
const PENDING = "Algumas transmissões estão pendentes. Tente sincronizar novamente.";
const UNAVAILABLE = "O bridge local não está disponível.";
const PORT_BUSY = "Porta 1984 indisponível. Feche o serviço que ocupa a porta e tente novamente.";

/** go2rtc's answer when it did what was asked but had no file to save it to. */
const NOT_SAVED = "config file disabled";
/** go2rtc hides the user and password in every address it returns. */
const masked = (source: string) => source.replace(/:\/\/[\w.~!$&'()*+,;=%:-]+@/g, "://***@");

export interface ProbeResult {
	ok: boolean;
	message: string;
	reason?: FailureReason;
	/** Only when asked for. */
	picture?: TestPicture;
}
interface Producer {
	url?: string;
	id?: number;
	medias?: string[];
}
type Streams = Record<string, { producers?: Producer[] }>;

const probeMessages: Record<FailureReason, Text> = {
	authentication: "O dispositivo recusou as credenciais.",
	timeout: "Tempo de conexão esgotado.",
	unavailable: "Câmera indisponível.",
	"unsupported-codec": "Formato de vídeo não aceito.",
	unknown: "Não foi possível confirmar a conexão.",
};
function probeFailure(detail: string): ProbeResult {
	const reason = classifyFailure(detail);
	return { ok: false, reason, message: t(probeMessages[reason]) };
}

/** From "video, recvonly, H265" to "H.265". */
function codecOf(producer: Producer): string | null {
	const video = producer.medias?.find((media) => media.startsWith("video"));
	const codec = video?.split(", ")[2]?.split(/[ /]/)[0];
	return codec?.replace(/^H(26\d)$/, "H.$1") ?? null;
}
/** Until the next complete frame. Cameras usually send one every 2 to 4 seconds. */
const FRAME_TIMEOUT = 8000;

export function go2rtcBaseUrl(): string {
	return `http://${GO2RTC_HOST}:${GO2RTC_PORT}`;
}

function checkPort(): Promise<void> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", () => reject(new Error(t(PORT_BUSY))));
		server.listen({ host: GO2RTC_HOST, port: GO2RTC_PORT, exclusive: true }, () =>
			server.close(() => resolve()),
		);
	});
}

class Go2rtcService {
	private child: ChildProcess | null = null;
	private state: BridgeState = "stopped";
	private message?: string;
	private queue = Promise.resolve();
	private generation = 0;
	private desired: ResolvedCamera[] = [];
	private applied = new Map<string, string>();
	private schemes = new Set<string>();
	private extras = new Set<string>();
	private retry?: ReturnType<typeof setTimeout>;
	private attempts = 0;
	private readySince = 0;
	private controller = new AbortController();
	/** Hears what goes wrong, in go2rtc's own words: they may hold addresses. */
	onTrouble: (line: string) => void = () => {};

	getStatus(): BridgeStatus {
		return {
			state: this.state,
			baseUrl: go2rtcBaseUrl(),
			message: this.message,
		};
	}
	getPid() {
		return this.child?.pid;
	}

	/** A camera registered now, or a stream opened by `openExtra`. */
	hasStream(name: string): boolean {
		return this.applied.has(name) || this.extras.has(name);
	}

	hasScheme(scheme: string): boolean {
		return this.schemes.has(scheme.toLowerCase());
	}

	getCachedUsbMode(): UsbCaptureStatus["mode"] {
		return getCachedUsbMode();
	}

	async getUsbCaptureStatus(forceRefresh = false): Promise<UsbCaptureStatus> {
		const generation = this.generation;
		const previous = getCachedUsbMode();
		const previousDir = getFfmpegDir();
		const status = await detectUsbCaptureStatus({
			forceRefresh,
			hasV4l2: this.schemes.has("v4l2"),
		});
		if (forceRefresh && generation === this.generation && this.state === "ready") {
			if (status.mode === "ffmpeg" && (previous !== status.mode || previousDir !== getFfmpegDir())) {
				await this.restart(this.desired);
			} else if (previous !== status.mode) {
				await this.sync(this.desired);
			}
		}
		return status;
	}

	private enqueue<T>(run: () => Promise<T>): Promise<T> {
		const result = this.queue.then(run);
		this.queue = result.then(
			() => {},
			() => {},
		);
		return result;
	}

	start(cameras: ResolvedCamera[]): Promise<void> {
		if (this.state === "stopped") this.state = "starting";
		this.desired = cameras;
		const generation = this.generation;
		return this.enqueue(async () => {
			if (generation !== this.generation) throw new Error(t(UNAVAILABLE));
			if (this.state === "ready") return this.reconcile(cameras);
			this.cancelRetry();
			await this.launch(generation);
		});
	}

	sync(cameras: ResolvedCamera[]): Promise<void> {
		if (this.state === "stopped") return Promise.reject(new Error(t(UNAVAILABLE)));
		this.desired = cameras;
		const generation = this.generation;
		return this.enqueue(async () => {
			if (generation !== this.generation || this.state !== "ready") throw new Error(t(UNAVAILABLE));
			await this.reconcile(cameras);
		});
	}

	restart(cameras: ResolvedCamera[]): Promise<void> {
		const stopped = this.stop();
		this.state = "starting";
		this.desired = cameras;
		const generation = this.generation;
		return this.enqueue(async () => {
			await stopped;
			await this.launch(generation);
		});
	}

	private cancelRetry() {
		clearTimeout(this.retry);
		this.retry = undefined;
		this.attempts = 0;
	}

	private failed(message: string) {
		this.state = "error";
		this.message = message;
		this.onTrouble(message);
		const delay = RETRY_DELAYS[this.attempts];
		if (message === t(PORT_BUSY) || !delay) {
			if (!delay) this.message += " Reinicie o bridge manualmente.";
			return;
		}
		this.attempts++;
		const generation = this.generation;
		this.retry = setTimeout(() => {
			this.retry = undefined;
			void this.enqueue(async () => {
				if (generation === this.generation && this.state === "error") await this.launch(generation);
			}).catch(() => {});
		}, delay);
	}

	private async launch(generation: number) {
		if (generation !== this.generation) throw new Error(t(UNAVAILABLE));
		this.state = "starting";
		this.message = undefined;
		this.controller = new AbortController();
		this.applied.clear();
		this.extras.clear();
		try {
			await deleteLegacyGo2rtcConfig();
			await checkPort();
			this.controller.signal.throwIfAborted();
			const ffmpegDir = getFfmpegDir();
			const inheritedPath = process.env.PATH ?? "";
			const env =
				ffmpegDir
					? { ...process.env, PATH: `${ffmpegDir}${delimiter}${inheritedPath}` }
					: undefined;
			const child = spawn(go2rtcExecutablePath(host().resourcesFolder), buildGo2rtcLaunchArguments(), {
				windowsHide: true,
				stdio: ["ignore", "pipe", "pipe"],
				...(env && { env }),
			});
			this.child = child;
			// Always read, or a full pipe would stop go2rtc.
			for (const output of [child.stdout, child.stderr])
				if (output) createInterface({ input: output }).on("line", (line) => this.onTrouble(line));
			const lost = () => {
				if (child !== this.child || generation !== this.generation || this.controller.signal.aborted) return;
				this.controller.abort();
				if (this.state === "starting") return; // launch handles startup failure once
				if (Date.now() - this.readySince >= 30000) this.attempts = 0;
				void this.enqueue(async () => {
					if (this.child === child) await this.terminate();
				});
				this.failed(t("O go2rtc encerrou inesperadamente."));
			};
			child.on("error", lost);
			child.once("exit", lost);
			await this.waitUntilReady(this.desired);
			this.controller.signal.throwIfAborted();
		} catch (error) {
			await this.terminate();
			if (generation !== this.generation) throw new Error(t(UNAVAILABLE));
			const message =
				error instanceof Error && error.message === t(PORT_BUSY)
					? t(PORT_BUSY)
					: t("Falha ao iniciar o go2rtc local.");
			this.failed(message);
			throw new Error(message);
		}
		this.state = "ready";
		this.readySince = Date.now();
		await this.reconcile(this.desired);
	}

	private request(url: string, method = "GET", timeout = 6000) {
		const signal = this.controller.signal;
		signal.throwIfAborted();
		return fetch(url, {
			method,
			redirect: "error",
			signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
		});
	}

	private async waitUntilReady(cameras: ResolvedCamera[]) {
		const schemes = new Set(
			cameras
				.flatMap((c) => [c.lowSource, c.highSource])
				.filter((source) => !isUsbAddress(source))
				.map((source) => source.split(":")[0].toLowerCase()),
		);
		const deadline = Date.now() + 15000;
		while (Date.now() < deadline) {
			this.controller.signal.throwIfAborted();
			try {
				const response = await this.request(go2rtcBaseUrl() + "/api", "GET", 1000);
				await response.body?.cancel();
				if (response.ok) {
					const supported = await (await this.request(go2rtcBaseUrl() + "/api/schemes", "GET", 1000)).json();
					if (Array.isArray(supported)) {
						this.schemes = new Set(supported.map((entry) => String(entry).toLowerCase()));
						if ([...schemes].every((s) => this.schemes.has(s))) return;
					}
				}
			} catch {
				this.controller.signal.throwIfAborted();
			}
			await new Promise((resolve) => setTimeout(resolve, 300));
		}
		throw new Error(t(UNAVAILABLE));
	}

	private async streams(): Promise<Streams> {
		const result = await this.request(go2rtcBaseUrl() + "/api/streams");
		if (!result.ok) throw new Error(t(PENDING));
		const data = await result.json();
		if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(t(PENDING));
		return data as Streams;
	}

	private async v4l2Sources(): Promise<string[]> {
		try {
			const response = await this.request(go2rtcBaseUrl() + "/api/v4l2", "GET", 1500);
			const { sources } = await response.json() as { sources?: unknown };
			return Array.isArray(sources)
				? sources.flatMap((source) => typeof source?.url === "string" ? [source.url] : [])
				: [];
		} catch {
			return [];
		}
	}

	private async reconcile(cameras: ResolvedCamera[]) {
		const base = go2rtcBaseUrl();
		const hasUsb = cameras.some((c) => isUsbAddress(c.lowSource) || isUsbAddress(c.highSource));
		const usbMode = hasUsb
			? (await detectUsbCaptureStatus({ hasV4l2: this.schemes.has("v4l2") })).mode
			: getCachedUsbMode();
		const v4l2Sources = hasUsb && usbMode === "v4l2" ? await this.v4l2Sources() : [];
		const resolvedCameras = cameras.flatMap((camera) => {
			const lowSource = resolveRuntimeSource(camera.lowSource, usbMode, v4l2Sources);
			const highSource = resolveRuntimeSource(camera.highSource, usbMode, v4l2Sources);
			if (!lowSource || !highSource) return [];
			return [{ ...camera, lowSource, highSource }];
		});
		const registrations = buildStreamRegistrations(base, resolvedCameras);
		const wanted = new Set(registrations.map((s) => s.name));
		let pending = false;
		// Inline config cannot be persisted. A PUT or DELETE can report 400 after
		// applying the change. Always inspect the live registry, even on error.
		// The registry cannot show a change of password: the answer to the PUT does.
		for (const { name, url, source } of registrations) {
			if (this.applied.get(name) === source) continue;
			this.applied.set(name, ""); // retain uncertain PUTs for cleanup on removal
			try {
				const response = await this.request(url, "PUT");
				if (!response.ok && (await response.text()).trim() !== NOT_SAVED) throw new Error(t(PENDING));
				const producers = (await this.streams())[name]?.producers;
				if (producers?.length !== 1 || producers[0].url !== masked(source)) throw new Error(t(PENDING));
				this.applied.set(name, source);
			} catch {
				pending = true;
			}
		}
		for (const name of this.applied.keys()) {
			if (wanted.has(name)) continue;
			try {
				const response = await this.request(base + "/api/streams?src=" + encodeURIComponent(name), "DELETE");
				await response.body?.cancel();
				if (Object.hasOwn(await this.streams(), name)) throw new Error(t(PENDING));
				this.applied.delete(name);
			} catch {
				pending = true;
			}
		}
		this.controller.signal.throwIfAborted();
		this.message = pending ? PENDING : undefined;
		if (pending) throw new Error(t(PENDING));
	}

	probe(source: string, withPicture = false): Promise<ProbeResult> {
		const generation = this.generation;
		return this.enqueue(async () => {
			if (generation !== this.generation || this.state !== "ready")
				return { ok: false, reason: "unavailable", message: t(UNAVAILABLE) };
			let effectiveSource = source;
			if (isUsbAddress(source)) {
				const status = await detectUsbCaptureStatus({ hasV4l2: this.schemes.has("v4l2") });
				const v4l2Sources = status.mode === "v4l2" ? await this.v4l2Sources() : [];
				const translated = resolveRuntimeSource(source, status.mode, v4l2Sources);
				if (!translated) return { ok: false, reason: "unavailable", message: t(FFMPEG_INSTALL_HINT) };
				effectiveSource = translated;
			}
			const base = go2rtcBaseUrl() + "/api/";
			const name = "probe_" + randomBytes(12).toString("hex");
			const stream = base + "streams?src=" + name;
			const preload = base + "preload?src=" + name;
			try {
				const registration = await this.request(
					base + "streams?name=" + name + "&src=" + encodeURIComponent(effectiveSource),
					"PUT",
				);
				await registration.body?.cancel();
				const response = await this.request(preload, "PUT");
				const detail = await response.text();
				// Even a successful preload can return 500 (config file disabled).
				const producer = (await this.streams())[name]?.producers?.[0];
				if (producer?.id != null && producer.medias?.length) {
					const connected = { ok: true, message: t("Conexão estabelecida.") };
					if (!withPicture) return connected;
					const codec = codecOf(producer);
					const jpeg = codec === "JPEG" || codec === "MJPEG";
					const frame = await this.frame(name, jpeg ? "jpeg" : "mp4");
					return { ...connected, picture: { codec, frame, ...(jpeg && { format: "jpeg" as const }) } };
				}
				return probeFailure(detail);
			} catch (error) {
				return probeFailure(error instanceof Error ? error.name + " " + error.message : "");
			} finally {
				for (const url of [preload, stream]) {
					try {
						const response = await this.request(url, "DELETE");
						await response.body?.cancel();
					} catch {
						/* The child may already have exited. */
					}
				}
			}
		});
	}

	/** A stream outside the registered cameras. Whoever opens it must close it. */
	openExtra(source: string): Promise<string> {
		const generation = this.generation;
		return this.enqueue(async () => {
			if (generation !== this.generation || this.state !== "ready") throw new Error(t(UNAVAILABLE));
			const name = "extra_" + randomBytes(12).toString("hex");
			const response = await this.request(
				go2rtcBaseUrl() + "/api/streams?name=" + name + "&src=" + encodeURIComponent(source),
				"PUT",
			);
			if (!response.ok && (await response.text()).trim() !== NOT_SAVED) throw new Error(t(UNAVAILABLE));
			this.extras.add(name);
			return name;
		});
	}
	closeExtra(name: string): Promise<void> {
		this.extras.delete(name);
		return this.enqueue(async () => {
			// A stopped or restarted go2rtc has already forgotten it.
			if (this.state !== "ready") return;
			const response = await this.request(go2rtcBaseUrl() + "/api/streams?src=" + name, "DELETE");
			await response.body?.cancel();
		}).catch(() => {});
	}

	/** One frame from the connection already open. Only in memory. */
	private async frame(name: string, format: "jpeg" | "mp4"): Promise<Uint8Array | null> {
		try {
			const response = await this.request(`${go2rtcBaseUrl()}/api/frame.${format}?src=${name}`, "GET", FRAME_TIMEOUT);
			if (!response.ok) return null;
			const frame = new Uint8Array(await response.arrayBuffer());
			return frame.length ? frame : null;
		} catch {
			return null;
		}
	}

	stop(): Promise<void> {
		this.generation++;
		this.cancelRetry();
		this.controller.abort();
		this.state = "stopped";
		this.message = undefined;
		this.desired = [];
		return this.enqueue(async () => {
			await this.terminate();
			this.applied.clear();
			await deleteLegacyGo2rtcConfig();
		});
	}

	private async terminate() {
		const child = this.child;
		this.child = null;
		if (!child || child.exitCode !== null || child.signalCode || !child.pid) return;
		await new Promise<void>((resolve) => {
			const timeout = setTimeout(() => {
				if (child.pid) forceKill(child.pid);
				resolve();
			}, 3000);
			child.once("exit", () => {
				clearTimeout(timeout);
				resolve();
			});
			child.kill();
		});
	}
}
export const go2rtcService = new Go2rtcService();
