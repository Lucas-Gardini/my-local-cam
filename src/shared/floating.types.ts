import type { CameraViewModel } from "./camera.types";
import type { CameraQuality } from "./settings.types";

export interface FloatingPreferences {
	enabled: boolean;
	toggleShortcut: string;
	nextShortcut: string;
	quality: CameraQuality;
	audio: boolean;
}

export interface FloatingBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Machine-local, like the window bounds: it never goes into a backup. */
export interface StoredFloating extends FloatingPreferences {
	cameraId: string | null;
	bounds?: FloatingBounds;
}

export type FloatingShortcut = "toggleShortcut" | "nextShortcut";

export interface FloatingState extends FloatingPreferences {
	camera: CameraViewModel | null;
	adjusting: boolean;
	/** Shortcuts another program already owns. */
	unavailable: FloatingShortcut[];
}
