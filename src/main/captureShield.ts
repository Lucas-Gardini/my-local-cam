import type { HideFromCapture } from "@shared/settings.types";

export interface ShieldedWindow {
	setContentProtection(on: boolean): void;
	on(event: "show" | "closed", run: () => void): unknown;
}
type Kind = keyof HideFromCapture;

/**
 * Asks the system to leave the windows out of screenshots, calls and streams. Only what the user
 * chose: before the answer, no window is touched.
 */
export function createCaptureShield(read: () => HideFromCapture | undefined, available: boolean) {
	const windows = new Map<ShieldedWindow, { kind: Kind; hidden: boolean }>();
	function update(window: ShieldedWindow, again = false) {
		const entry = windows.get(window);
		if (!available || !entry) return;
		const hidden = read()?.[entry.kind] ?? false;
		if (hidden === entry.hidden && !(again && hidden)) return;
		entry.hidden = hidden;
		window.setContentProtection(hidden);
	}
	return {
		available,
		add(window: ShieldedWindow, kind: Kind) {
			windows.set(window, { kind, hidden: false });
			// Hiding and showing again has already lost the protection in some versions of Electron.
			window.on("show", () => update(window, true));
			window.on("closed", () => windows.delete(window));
			update(window);
		},
		apply() {
			for (const window of windows.keys()) update(window);
		},
	};
}
