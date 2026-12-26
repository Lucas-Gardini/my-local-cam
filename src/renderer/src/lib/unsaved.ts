import { useLayoutEffect } from "react";

const unsaved = new Set<symbol>();

/** Returns the function that takes the mark away. */
export function markUnsaved() {
	const mark = Symbol();
	unsaved.add(mark);
	return () => {
		unsaved.delete(mark);
	};
}
export const hasUnsaved = () => unsaved.size > 0;

/** While `changed`, leaving the page asks first. */
export function useUnsaved(changed: boolean) {
	useLayoutEffect(() => (changed ? markUnsaved() : undefined), [changed]);
}

/** Missing and empty fields are the same thing in a form. */
export function isChanged<T extends object>(form: T, saved: T) {
	return (Object.keys(form) as (keyof T)[]).some((key) => (form[key] ?? "") !== (saved[key] ?? ""));
}

const FIELDS = "input:not([type=checkbox]),textarea,select,[contenteditable]";

export function escapeAction({
	focused,
	dialogOpen,
	handled,
}: {
	focused: { closest(selector: string): unknown } | null;
	dialogOpen: boolean;
	handled: boolean;
}): "none" | "blur" | "leave" {
	if (dialogOpen || handled) return "none";
	return focused?.closest(FIELDS) ? "blur" : "leave";
}
