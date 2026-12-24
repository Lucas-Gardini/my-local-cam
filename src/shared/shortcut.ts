/** Global shortcuts in Electron's accelerator format, always as Control+Alt+Shift+Key. */
interface KeyPress {
	code: string;
	ctrlKey: boolean;
	altKey: boolean;
	shiftKey: boolean;
	metaKey: boolean;
}

const named: Record<string, string> = {
	ArrowUp: "Up",
	ArrowDown: "Down",
	ArrowLeft: "Left",
	ArrowRight: "Right",
	Home: "Home",
	End: "End",
	PageUp: "PageUp",
	PageDown: "PageDown",
	Insert: "Insert",
};
const labels: Record<string, string> = {
	Control: "Ctrl",
	Up: "↑",
	Down: "↓",
	Left: "←",
	Right: "→",
};
const KEY = /^([A-Z0-9]|F([1-9]|1\d|2[0-4])|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert)$/;

/** A global shortcut takes the keys away from every program, so typing and copying must stay free. */
export function isShortcut(value: string): boolean {
	const parts = value.split("+");
	const key = parts.pop() ?? "";
	const modifiers = ["Control", "Alt", "Shift"].filter((name) => parts.includes(name));
	if (!KEY.test(key) || modifiers.join("+") !== parts.join("+")) return false;
	if (!parts.includes("Control") && !parts.includes("Alt")) return false;
	return /^F\d/.test(key) ? value !== "Alt+F4" : parts.length >= 2;
}

export function shortcutFromKey(event: KeyPress): string | null {
	if (event.metaKey) return null;
	const key = named[event.code] ?? event.code.replace(/^(Key|Digit)/, "");
	const shortcut = [
		event.ctrlKey && "Control",
		event.altKey && "Alt",
		event.shiftKey && "Shift",
		key,
	]
		.filter(Boolean)
		.join("+");
	return isShortcut(shortcut) ? shortcut : null;
}

export function formatShortcut(shortcut: string): string {
	return shortcut
		.split("+")
		.map((part) => labels[part] ?? part)
		.join(" + ");
}
