import { type ChildProcess, spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

const TOOL = "dbus-monitor";
const RETRY = 10_000;

/** GNOME, KDE, Cinnamon, MATE and Xfce announce the lock with the same signal, each under its name. */
const announcement = /^signal .*interface=[\w.]+\.ScreenSaver; member=ActiveChanged\b/i;

/** Reads the text of dbus-monitor: a line with the signal, then a line with its value. */
export function createSignalReader(locked: () => void) {
	let rest = "";
	let announced = false;
	return (chunk: string) => {
		const lines = (rest + chunk).split("\n");
		rest = lines.pop() ?? "";
		for (const line of lines) {
			if (announced && line.trim() === "boolean true") locked();
			announced = announcement.test(line);
		}
	};
}

type Listener = Pick<ChildProcess, "on" | "kill" | "stdout">;

interface Dependencies {
	start?(): Listener;
	locked(): void;
}

const startMonitor = (): Listener =>
	spawn(TOOL, ["--session", "type='signal',member='ActiveChanged'"], { stdio: ["ignore", "pipe", "ignore"] });

/** Electron only reports the screen lock on Windows and macOS. The process exists only while the option is on. */
export function createLinuxScreenLock({ start = startMonitor, locked }: Dependencies) {
	let child: Listener | null = null;
	let retry: ReturnType<typeof setTimeout> | undefined;

	function listen() {
		const current = start();
		child = current;
		const read = createSignalReader(locked);
		current.stdout?.on("data", (data) => {
			if (child === current) read(String(data));
		});
		const lost = () => {
			if (child !== current) return;
			child = null;
			retry = setTimeout(() => {
				retry = undefined;
				listen();
			}, RETRY);
		};
		current.on("error", lost);
		current.on("exit", lost);
	}

	return {
		set(on: boolean) {
			if (on === !!(child || retry)) return;
			if (on) return listen();
			clearTimeout(retry);
			retry = undefined;
			const current = child;
			child = null;
			current?.kill();
		},
	};
}

export function canReadLinuxLock(path = process.env.PATH ?? ""): boolean {
	return path.split(delimiter).some((folder) => {
		try {
			accessSync(join(folder, TOOL), constants.X_OK);
			return true;
		} catch {
			return false;
		}
	});
}
