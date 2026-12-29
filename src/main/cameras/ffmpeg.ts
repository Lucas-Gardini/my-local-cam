import { t } from "@shared/i18n";
import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { UsbCaptureStatus } from "@shared/camera.types";
import { isUsbAddress, parseUsbAddress } from "@shared/usb";

export const FFMPEG_MISSING_MESSAGE = "ffmpeg não instalado";
export const FFMPEG_INSTALL_HINT =
	"ffmpeg não instalado. Instale o FFmpeg (ex.: winget install Gyan.FFmpeg) e clique em Verificar novamente.";

let lastFfmpegPath: string | null = null;
let cachedMode: UsbCaptureStatus["mode"] = process.platform === "linux" ? "v4l2" : "missing";

export function getCachedUsbMode(): UsbCaptureStatus["mode"] {
	return cachedMode;
}

export function getFfmpegDir(): string | null {
	return lastFfmpegPath ? dirname(lastFfmpegPath) : null;
}

/** Searches `envPath` for an executable `ffmpeg` binary without spawning a shell. */
export function findFfmpeg(
	envPath: string = process.env.PATH ?? "",
	platform: NodeJS.Platform = process.platform,
): string | null {
	const delimiter = platform === "win32" ? ";" : ":";
	const binary = platform === "win32" ? "ffmpeg.exe" : "ffmpeg";

	for (const rawDir of envPath.split(delimiter)) {
		const dir = rawDir.trim().replace(/^"|"$/g, "");
		if (!dir) continue;
		const candidate = join(dir, binary);
		try {
			if (!statSync(candidate).isFile()) continue;
			if (platform !== "win32") accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {
			// Keep checking the remaining PATH entries.
		}
	}
	return null;
}

function expandWindowsVars(value: string): string {
	return value.replace(/%([^%]+)%/g, (match, name: string) => process.env[name] ?? match);
}

function queryRegPath(key: string): Promise<string> {
	return new Promise((resolve) => {
		execFile(
			"reg.exe",
			["query", key, "/v", "Path"],
			{ windowsHide: true, timeout: 4000 },
			(error, stdout) => {
				if (error || !stdout) return resolve("");
				const line = stdout
					.split(/\r?\n/)
					.find((entry) => /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+/i.test(entry));
				if (!line) return resolve("");
				const value = line.replace(/^\s*Path\s+REG_(?:EXPAND_)?SZ\s+/i, "").trim();
				resolve(expandWindowsVars(value));
			},
		);
	});
}

/** Re-reads Windows user and machine PATH from the registry without spawning a shell. */
export async function refreshWindowsPath(): Promise<string> {
	if (process.platform !== "win32") return process.env.PATH ?? "";
	const [machine, user] = await Promise.all([
		queryRegPath("HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"),
		queryRegPath("HKCU\\Environment"),
	]);
	const merged = [process.env.PATH ?? "", machine, user].filter(Boolean).join(";");
	return merged;
}

export async function getUsbCaptureStatus(options: {
	forceRefresh?: boolean;
	hasV4l2?: boolean;
	platform?: NodeJS.Platform;
	envPath?: string;
} = {}): Promise<UsbCaptureStatus> {
	const platform = options.platform ?? process.platform;
	const useGlobalState = options.platform === undefined && options.envPath === undefined;

	if (platform === "linux" && options.hasV4l2) {
		if (useGlobalState) cachedMode = "v4l2";
		return { available: true, mode: "v4l2" };
	}

	const envPath = options.envPath ?? process.env.PATH ?? "";
	let found = findFfmpeg(envPath, platform);
	if (!found && platform === "win32" && options.forceRefresh && options.envPath === undefined) {
		found = findFfmpeg(await refreshWindowsPath(), platform);
	}

	if (!found && useGlobalState && lastFfmpegPath && !options.forceRefresh) {
		found = findFfmpeg(dirname(lastFfmpegPath), platform);
	}
	if (useGlobalState) {
		lastFfmpegPath = found;
		cachedMode = found ? "ffmpeg" : "missing";
	}

	return found
		? { available: true, mode: "ffmpeg" }
		: { available: false, mode: "missing", message: t(FFMPEG_MISSING_MESSAGE) };
}

/** Translates a validated `usb://<index>` source into a go2rtc runtime source in memory. */
export function resolveRuntimeSource(
	source: string,
	mode: UsbCaptureStatus["mode"],
	v4l2Sources: string[] = [],
	platform: NodeJS.Platform = process.platform,
): string | null {
	if (!isUsbAddress(source)) return source;
	const { index } = parseUsbAddress(source);
	if (mode === "v4l2") {
		const prefix = `v4l2:device?video=/dev/video${index}&input_format=`;
		const formats = /^(?:h264|mjpeg|hevc|yuyv422|nv12)&video_size=\d+x\d+&framerate=\d+$/;
		return v4l2Sources.find((url) => url.startsWith(prefix) && formats.test(url.slice(prefix.length)))
			?? prefix + "mjpeg";
	}
	if (mode === "ffmpeg") {
		const device = platform === "linux" ? `/dev/video${index}` : index;
		return `ffmpeg:device?video=${device}#video=h264`;
	}
	return null;
}
