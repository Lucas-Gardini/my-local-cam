import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const defaultConfig = () => process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
// An AppImage runs from a temporary mount: the file the user opened is in APPIMAGE.
const defaultExecutable = () => process.env.APPIMAGE || process.execPath;

/** Electron's login item API does not cover Linux, where desktops read ~/.config/autostart. */
export function setLinuxAutostart(
	enabled: boolean,
	executable = defaultExecutable(),
	config = defaultConfig(),
): void {
	const folder = join(config, "autostart");
	const file = join(folder, "mylocalcam.desktop");
	if (!enabled) {
		rmSync(file, { force: true });
		return;
	}
	// Desktop entry rules: quoted argument, then escaped again as a string.
	const quoted = executable
		.replace(/["`$\\]/g, "\\$&")
		.replaceAll("\\", "\\\\")
		.replaceAll("%", "%%");
	mkdirSync(folder, { recursive: true });
	writeFileSync(
		file,
		`[Desktop Entry]\nType=Application\nName=MyLocalCam\nExec="${quoted}"\nTerminal=false\n`,
	);
}
