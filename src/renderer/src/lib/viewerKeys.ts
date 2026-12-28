interface Press {
	key: string;
	ctrlKey: boolean;
	altKey: boolean;
	metaKey: boolean;
	shiftKey?: boolean;
	repeat: boolean;
}

interface Screen {
	/** Cameras of the layout, in reading order. */
	cameras: string[];
	expanded: string | null;
	layouts: string[];
	/** Typing in a field or with a dialog open. */
	blocked: boolean;
}

export function viewerAction(press: Press, screen: Screen): { camera: string } | { layout: string } | null {
	const { key, ctrlKey, altKey, metaKey, repeat } = press;
	if (screen.blocked || altKey || metaKey || repeat) return null;
	if (/^[1-9]$/.test(key)) {
		const id = (ctrlKey ? screen.layouts : screen.cameras)[Number(key) - 1];
		if (!id) return null;
		return ctrlKey ? { layout: id } : { camera: id };
	}
	const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
	const { cameras, expanded } = screen;
	// Shift with the arrows belongs to the zoom.
	if (!step || ctrlKey || press.shiftKey || !expanded || cameras.length < 2) return null;
	const at = cameras.indexOf(expanded);
	return { camera: cameras[(at + step + cameras.length) % cameras.length] };
}

/** Whether the keyboard belongs to a field or to a dialog now. */
export const keyboardBusy = () =>
	!!document.querySelector("dialog[open]") ||
	!!document.activeElement?.closest("input:not([type=checkbox]),textarea,select,[contenteditable]");
