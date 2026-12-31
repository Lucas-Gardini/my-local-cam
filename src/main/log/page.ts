import { mkdirSync } from "node:fs";
import { app, shell } from "electron";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { guarded } from "../ipc/guard";
import { clearLog, flushLog, logFolder, logSize, pageError } from "./index";

/** What the windows have to do with the log. */
export function registerLog(): void {
	app.on("web-contents-created", (_event, page) => {
		page.on("console-message", ({ level, message }) => {
			if (level === "error") pageError(message);
		});
	});
	guarded.handle(IPC_CHANNELS.logSize, logSize);
	guarded.handle(IPC_CHANNELS.logClear, clearLog);
	guarded.handle(IPC_CHANNELS.logOpenFolder, async () => {
		flushLog();
		mkdirSync(logFolder(), { recursive: true });
		if (await shell.openPath(logFolder())) throw new Error("Pasta indisponível.");
	});
}
