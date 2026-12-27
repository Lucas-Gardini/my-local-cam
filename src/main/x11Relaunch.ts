type Env = Record<string, string | undefined>;

/**
 * On Wayland a program cannot place its windows or keep them above the others, which the
 * floating camera needs, so the app runs through XWayland. Electron only accepts that choice on
 * the command line: `app.commandLine` is read too late. Returns how to start again, or null.
 */
export function x11Relaunch(env: Env, argv: string[], platform: string = process.platform) {
	const [executable, ...args] = argv;
	if (platform !== "linux" || !env.WAYLAND_DISPLAY || !env.DISPLAY) return null;
	// electron-vite stops when the process it started ends.
	if (env.ELECTRON_RENDERER_URL) return null;
	if (args.some((arg) => arg.startsWith("--ozone-platform"))) return null;
	const extracted = env.APPDIR?.includes("appimage_extracted_");
	return {
		// The mounted AppImage goes away with this process: open the file again.
		command: env.APPIMAGE || executable,
		args: [...args, "--ozone-platform=x11"],
		env: extracted ? { ...env, APPIMAGE_EXTRACT_AND_RUN: "1" } : env,
	};
}
