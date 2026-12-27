import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmdirSync } from "node:fs";
import path from "node:path";

/**
 * Only the copy installed by our installer, in a folder this user can change. An installation for
 * every user would ask for the administrator in the middle of a silent update: there, the link stays.
 */
export function canReplaceItself(executable: string, platform = process.platform): boolean {
	const folder = path.dirname(executable);
	if (platform !== "win32" || !existsSync(path.join(folder, "Uninstall MyLocalCam.exe"))) return false;
	try {
		rmdirSync(mkdtempSync(path.join(folder, ".atualizar-")));
		return true;
	} catch {
		return false;
	}
}

/** Silent, in the folder already chosen, keeping the user's data and opening the app at the end. */
export const INSTALLER_OPTIONS = ["--updated", "/S", "--force-run"];

export function runInstaller(file: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(file, INSTALLER_OPTIONS, { detached: true, stdio: "ignore" });
		child.once("error", reject);
		child.once("spawn", () => {
			child.unref();
			resolve();
		});
	});
}
