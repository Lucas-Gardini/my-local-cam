import { dialog, app, BrowserWindow, screen, type IpcMainInvokeEvent } from "electron";
import { writeFile } from "node:fs/promises";
import { z } from "zod";
import pidusage from "pidusage";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { guarded, isLocked } from "./guard";
import { summarizeMemory } from "../appMetrics";
import { createMainWindow } from "../createWindow";
import { unlockAttempts } from "../settings/settingsService";
import { hasWeakStorage } from "../storage/vault";
import { go2rtcService } from "../bridge/go2rtcService";

export function notify(kind: string) {
	for (const w of BrowserWindow.getAllWindows()) w.webContents.send("session:change", kind);
}
function owner(event: IpcMainInvokeEvent) {
	const win = BrowserWindow.fromWebContents(event.sender);
	if (!win) throw new Error("Janela fechada");
	return win;
}
function watch(win: BrowserWindow) {
	const send = () => win.webContents.send(C.windowMaximizedChanged, win.isMaximized());
	win.on("maximize", send);
	win.on("unmaximize", send);
}
export function registerWindowHandlers(main: BrowserWindow) {
	const extra = new Map<number, BrowserWindow>();
	watch(main);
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
	guarded.handle("session:report", async (e, raw) => {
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
					{ players, metrics: await metrics(), bridge: go2rtcService.getStatus().state },
					null,
					2,
				),
			);
	});
	guarded.handle("session:monitors", () => {
		const home = screen.getDisplayMatching(main.getBounds()).id;
		extra.get(home)?.close();
		for (const { id, workArea } of screen.getAllDisplays()) {
			if (id === home || extra.has(id)) continue;
			const win = createMainWindow({ ...workArea, maximized: true });
			extra.set(id, win);
			watch(win);
			win.once("closed", () => extra.delete(id));
		}
		return extra.size;
	});
	screen.on("display-removed", (_, display) => extra.get(display.id)?.close());
	main.once("closed", () => {
		for (const win of extra.values()) win.close();
	});
}
