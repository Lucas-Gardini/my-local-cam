import { t } from "@shared/i18n";
import { dialog, app, BrowserWindow, type Display, screen, type IpcMainInvokeEvent } from "electron";
import { writeFile } from "node:fs/promises";
import { z } from "zod";
import pidusage from "pidusage";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { onPublish, publish } from "../events";
import { guarded, isLocked } from "./guard";
import { summarizeMemory } from "../appMetrics";
import { createMainWindow } from "../createWindow";
import { chooseMonitor, describeMonitors, layoutFor, rememberLayout, type SavedMonitor, toOpen } from "../monitors";
import { applicationStore } from "../storage/applicationStore";
import { getPreferences, unlockAttempts } from "../settings/settingsService";
import { hasWeakStorage } from "../storage/vault";
import { go2rtcService } from "../bridge/go2rtcService";
import { logLines } from "../log";
import { reportExtrasSchema } from "@shared/schemas";

export const notify = (kind: string) => publish(kind);
onPublish((kind, except) => {
	for (const { webContents } of BrowserWindow.getAllWindows())
		if (String(webContents.id) !== except) webContents.send("session:change", kind);
});
function owner(event: IpcMainInvokeEvent) {
	const win = BrowserWindow.fromWebContents(event.sender);
	if (!win) throw new Error(t("Janela fechada"));
	return win;
}
function watch(win: BrowserWindow) {
	const send = () => win.webContents.send(C.windowMaximizedChanged, win.isMaximized());
	win.on("maximize", send);
	win.on("unmaximize", send);
}
/** `onWatching` hears which windows show Ao vivo. */
export function registerWindowHandlers(main: BrowserWindow, onWatching: (window: number, on: boolean) => void) {
	const extra = new Map<number, BrowserWindow>();
	watch(main);
	const mainId = main.id;
	main.once("closed", () => onWatching(mainId, false));
	const saved = () => applicationStore.getSettings().monitors ?? [];
	const save = (monitors: SavedMonitor[]) =>
		applicationStore.setSettings({ ...applicationStore.getSettings(), monitors });
	const home = () => screen.getDisplayMatching(main.getBounds()).id;
	const monitorOf = (event: IpcMainInvokeEvent) => {
		const id = [...extra].find(([, win]) => win.webContents === event.sender)?.[0];
		return screen.getAllDisplays().find((display) => display.id === id);
	};
	guarded.handle(C.windowMinimize, (e) => owner(e).minimize());
	guarded.handle(C.windowClose, (e) => owner(e).close());
	guarded.handle(C.windowIsMaximized, (e) => owner(e).isMaximized());
	guarded.handle(C.windowToggleMaximize, (e) => {
		const win = owner(e);
		if (win.isMaximized()) win.unmaximize();
		else win.maximize();
	});
	guarded.handle("session:state", (e) => ({
		locked: isLocked(),
		unlockWaitMs: unlockAttempts.waitMs(),
		auxiliary: owner(e) !== main,
		weakStorage: hasWeakStorage(),
	}));
	async function metrics() {
		const metrics = app.getAppMetrics();
		const pid = go2rtcService.getPid();
		const bridge = pid ? await pidusage(pid).catch(() => null) : null;
		return {
			uptime: Math.floor(process.uptime()),
			appCpu: metrics.reduce((s, p) => s + p.cpu.percentCPUUsage, 0),
			appMemory: summarizeMemory(metrics),
			bridgeCpu: bridge?.cpu ?? null,
			bridgeMemory: bridge?.memory ?? null,
		};
	}
	guarded.handle("session:metrics", metrics);
	guarded.handle("session:report", async (e, raw, rawExtras) => {
		const { streams, log } = reportExtrasSchema.parse(rawExtras);
		const players = z
			.array(
				z.object({
					status: z.enum(["connecting", "online", "offline", "reconnecting", "stalled", "idle"]),
					attempts: z.number().int().nonnegative(),
					resolution: z
						.string()
						.regex(/^\d+\s*[x×]\s*\d+$/)
						.nullable()
						.catch(null),
				}),
			)
			.parse(raw);
		const { filePath } = await dialog.showSaveDialog(owner(e), {
			defaultPath: "diagnostico.json",
			filters: [{ name: "JSON", extensions: ["json"] }],
		});
		if (filePath && !isLocked())
			await writeFile(
				filePath,
				JSON.stringify(
					{
						players,
						streams,
						metrics: await metrics(),
						bridge: go2rtcService.getStatus().state,
						...(log && { log: logLines() }),
					},
					null,
					2,
				),
			);
	});
	function openOn({ id, workArea }: Display) {
		if (extra.has(id)) return;
		const win = createMainWindow({ ...workArea, maximized: true }, getPreferences().panel.fullscreen);
		const windowId = win.id;
		extra.set(id, win);
		watch(win);
		win.once("closed", () => {
			extra.delete(id);
			onWatching(windowId, false);
		});
	}
	function openMonitors() {
		extra.get(home())?.close();
		for (const display of toOpen(saved(), screen.getAllDisplays(), home())) openOn(display);
		return extra.size;
	}
	guarded.handle("session:monitors", openMonitors);
	guarded.handle("session:monitorList", () => describeMonitors(saved(), screen.getAllDisplays(), home()));
	guarded.handle("session:chooseMonitor", (_event, id: unknown, raw: unknown) => {
		const chosen = z.boolean().parse(raw);
		const display = screen.getAllDisplays().find((entry) => entry.id === id);
		if (!display) throw new Error(t("Monitor desconectado."));
		save(chooseMonitor(saved(), display, chosen));
		if (!chosen) extra.get(display.id)?.close();
		return describeMonitors(saved(), screen.getAllDisplays(), home());
	});
	guarded.handle("session:windowLayout", (event) => {
		const monitor = monitorOf(event);
		return monitor ? layoutFor(saved(), monitor) : null;
	});
	guarded.handle("session:rememberLayout", (event, id: unknown) => {
		const monitor = monitorOf(event);
		if (monitor) save(rememberLayout(saved(), monitor, z.string().max(1024).parse(id)));
	});
	guarded.handle("session:watching", (event, on: unknown) => onWatching(owner(event).id, z.boolean().parse(on)));
	/** Closed because the monitor went away, and not by the user. */
	const lost = new Set<number>();
	screen.on("display-removed", (_, { id }) => {
		if (extra.has(id)) lost.add(id);
		extra.get(id)?.close();
	});
	screen.on("display-added", (_, { id }) => {
		// The system takes a moment to settle where each monitor is.
		setTimeout(() => {
			const wanted = lost.delete(id) || getPreferences().reopenMonitors;
			if (!wanted || main.isDestroyed()) return;
			const display = toOpen(saved(), screen.getAllDisplays(), home()).find((entry) => entry.id === id);
			if (display) openOn(display);
		}, 1500);
	});
	if (getPreferences().reopenMonitors) openMonitors();
	main.once("closed", () => {
		for (const win of extra.values()) win.close();
	});
}
