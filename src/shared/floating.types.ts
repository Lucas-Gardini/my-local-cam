import type { CameraViewModel } from "./camera.types";
import type { CameraQuality } from "./settings.types";

export interface FloatingPreferences {
	enabled: boolean;
	toggleShortcut: string;
	nextShortcut: string;
	quality: CameraQuality;
	/** Only with one camera on screen. */
	audio: boolean;
	/** Cameras left out, so a new one takes part. */
	skip: string[];
	/** How many are on screen at once, up to `MAX_TOGETHER`. */
	together: number;
	/** Seconds until the next ones. 0 is off. */
	rotation: number;
	/** Of the whole window, in percent. */
	opacity: number;
}

export const MAX_TOGETHER = 4;
export const FLOATING_ROTATIONS = [0, 5, 10, 30, 60, 120];
export const MIN_OPACITY = 30;
export const FLOATING_MIN_SIZE = { width: 200, height: 112 };
/** Also for who used the floating camera before these existed. */
export const FLOATING_DEFAULTS = { skip: [], together: 1, rotation: 0, opacity: 100 };

export interface FloatingBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Machine-local, like the window bounds: it never goes into a backup. */
export interface StoredFloating extends FloatingPreferences {
	/** The first one on screen the last time the user changed it. */
	cameraId: string | null;
	bounds?: FloatingBounds;
}

export type FloatingShortcut = "toggleShortcut" | "nextShortcut";

export interface FloatingState extends FloatingPreferences {
	/** On screen now, or as soon as it opens. */
	cameras: CameraViewModel[];
	/** Whether this system can make the window see-through. */
	fadeable: boolean;
	adjusting: boolean;
	/** Shortcuts another program already owns. */
	unavailable: FloatingShortcut[];
}
