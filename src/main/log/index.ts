import { mkdirSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { app, shell } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";
import type { Camera } from "@shared/camera.types";
import { guarded } from "../ipc/guard";
import { applicationStore } from "../storage/applicationStore";
import { createErrorLog, FLUSH_EVERY } from "./errorLog";
import { createSanitizer } from "./sanitize";

/** What the app knows about a camera that must never be written. */
export function privateValues(camera: Camera): string[] {
	const parts = [camera.xaddrs, camera.lowQualitySource, camera.highQualitySource].flatMap((address) => {
		if (!address || !URL.canParse(address)) return address ? [address] : [];
		const { hostname, username, password } = new URL(address);
		return [hostname, username, decodeURIComponent(username), password, decodeURIComponent(password)];
	});
	// The identifier starts with the name of the camera, and the names of the streams with it.
	const slug = camera.id.replace(/-[\da-f]+$/, "");
	return [camera.name, camera.username, camera.password, camera.id, slug, camera.deviceId ?? "", ...parts];
}

const folder = () => path.join(app.getPath("userData"), "registro");
let log: ReturnType<typeof createErrorLog> | null = null;
/** Only grows: go2rtc may still speak of a camera that was just removed or changed. */
const known = new Set<string>();
let revision = -1;
let readAt = 0;
let clean: (text: string) => string = createSanitizer([]);

function cleaner() {
	const current = applicationStore.getCameraRevision();
	if (current === revision && Date.now() - readAt < 60_000) return clean;
	let person: string[] = [homedir()];
	try {
		person = [homedir(), userInfo().username];
	} catch {
		// Some systems have no name for the user.
	}
	for (const value of [
		...person,
		...applicationStore.getCameras().flatMap(privateValues),
		...applicationStore.getLayouts().map(({ name }) => name),
		...applicationStore.getRemote().devices.map(({ name }) => name),
	])
		known.add(value);
	clean = createSanitizer([...known]);
	revision = current;
	readAt = Date.now();
	return clean;
}

/** Only on this computer. Nothing is sent anywhere. */
export function logError(area: string, error: unknown): void {
	const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
	console.error(`[${area}] ${message}`);
	try {
		log?.add(area, message);
	} catch {
		// A failure while writing about a failure must not become another one.
	}
}
export const bridgeOutput = (line: string) => {
	try {
		log?.add("go2rtc", line);
	} catch {
		// As above.
	}
};
export const logLines = () => log?.lines() ?? [];
export const flushLog = () => log?.flush();

/** Call it after the cameras were decrypted: before that, there is no way to hide what they are called. */
export function startLog(): void {
	log = createErrorLog({ folder: folder(), clean: cleaner });
	setInterval(flushLog, FLUSH_EVERY).unref();
	process.on("uncaughtExceptionMonitor", (error) => {
		logError("app", error);
		flushLog();
	});
	process.on("unhandledRejection", (reason) => logError("app", reason));
	app.on("web-contents-created", (_event, page) => {
		page.on("console-message", ({ level, message }) => {
			if (level === "error") log?.add("interface", message);
		});
	});
	guarded.handle(IPC_CHANNELS.logSize, () => log?.size() ?? 0);
	guarded.handle(IPC_CHANNELS.logClear, () => log?.clear());
	guarded.handle(IPC_CHANNELS.logOpenFolder, async () => {
		flushLog();
		mkdirSync(folder(), { recursive: true });
		if (await shell.openPath(folder())) throw new Error("Pasta indisponível.");
	});
}
