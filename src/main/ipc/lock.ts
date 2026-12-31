import { t } from "@shared/i18n";

/** Apart from the windows, because the recording server uses the same cameras and has none. */
let locked = true;
export const isLocked = () => locked;
export const lockListeners = new Set<() => void>();
function setLocked(value: boolean) {
	locked = value;
	for (const listener of lockListeners) listener();
}
export function lock() {
	setLocked(true);
}
export function unlock() {
	setLocked(false);
}
export function assertUnlocked() {
	if (locked) throw new Error(t("Sessão bloqueada."));
}
