import type { PlayerState } from "./player";

export type OpeningSignal = "waiting" | "live" | "failed";

/** The drawing is never cut short, and a camera that does not answer never holds the app. */
export const OPENING_MIN = 2400;
export const OPENING_LIMIT = 6000;

/** The first failure is enough: the next attempt comes long after the limit. */
export function openingSignal(state: Pick<PlayerState, "status"> | undefined, unavailable = false): OpeningSignal {
	if (unavailable) return "failed";
	if (!state || state.status === "connecting") return "waiting";
	return state.status === "online" ? "live" : "failed";
}

/** `null` while the layout is not known yet. */
export function openingDone(signals: OpeningSignal[] | null, elapsed: number): boolean {
	if (elapsed >= OPENING_LIMIT) return true;
	return elapsed >= OPENING_MIN && !!signals && !signals.includes("waiting");
}

/** The size of the drawing in this window. */
export const openingFit = () => Math.min(2.2, Math.max(0.6, window.innerHeight / 590));

/**
 * The light of the opening, before the app itself loads. Resolves once it is on screen: from there
 * the compositor keeps it alive while the page is busy. React replaces it with the same light.
 */
export function lightUp(container: HTMLElement): Promise<void> {
	container.innerHTML = `<div class="opening" style="--fit:${openingFit()};--progress:0"><div class="opening-back"><div class="opening-glow"></div></div><div class="opening-stage"><div class="opening-led"></div></div></div>`;
	return new Promise((resolve) => {
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
		// A hidden window draws nothing.
		setTimeout(resolve, 150);
	});
}

const KEY = "opened";
/** Lasts as long as the window: a page that reloads does not open again. */
export const alreadyOpened = () => sessionStorage.getItem(KEY) !== null;
export const rememberOpening = () => sessionStorage.setItem(KEY, "1");
