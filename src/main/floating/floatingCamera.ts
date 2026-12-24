import type { CameraViewModel } from "@shared/camera.types";
import type {
	FloatingBounds,
	FloatingPreferences,
	FloatingShortcut,
	FloatingState,
	StoredFloating,
} from "@shared/floating.types";

export interface FloatingWindow {
	/** While adjusting, the window takes the mouse and the focus. Otherwise clicks go through it. */
	adjust(on: boolean): void;
	bounds(): FloatingBounds;
	place(saved: FloatingBounds | undefined): void;
	close(): void;
}

interface Dependencies {
	read(): StoredFloating;
	write(value: StoredFloating): void;
	cameras(): CameraViewModel[];
	isLocked(): boolean;
	changed(): void;
	shortcuts: {
		register(shortcut: string, run: () => void): boolean;
		unregister(shortcut: string): void;
	};
	open(saved: FloatingBounds | undefined, closed: () => void): FloatingWindow;
}

/** The window only exists while it is on screen, so hiding it always ends the video. */
export function createFloatingCamera(deps: Dependencies) {
	let win: FloatingWindow | null = null;
	let adjusting = false;
	let hideAfterAdjust = false;
	let disposed = false;
	let registered: string[] = [];
	let unavailable: FloatingShortcut[] = [];

	const available = () => deps.cameras().filter((camera) => camera.enabled);
	function current() {
		const cameras = available();
		const { cameraId } = deps.read();
		return cameras.find((camera) => camera.id === cameraId) ?? cameras[0] ?? null;
	}

	function show() {
		if (win || disposed || deps.isLocked() || !deps.read().enabled) return;
		win = deps.open(deps.read().bounds, () => {
			win = null;
			adjusting = false;
			deps.changed();
		});
	}
	function endAdjust() {
		if (!win || !adjusting) return;
		adjusting = false;
		deps.write({ ...deps.read(), bounds: win.bounds() });
		win.adjust(false);
	}
	function hide() {
		endAdjust();
		win?.close();
	}
	function next() {
		if (!win) return;
		const cameras = available();
		if (cameras.length < 2) return;
		const index = cameras.findIndex((camera) => camera.id === current()?.id);
		deps.write({ ...deps.read(), cameraId: cameras[(index + 1) % cameras.length].id });
		deps.changed();
	}

	function release() {
		for (const shortcut of registered) deps.shortcuts.unregister(shortcut);
		registered = [];
		unavailable = [];
	}
	function register() {
		release();
		const settings = deps.read();
		if (!settings.enabled || disposed) return;
		const actions = { toggleShortcut: () => (win ? hide() : show()), nextShortcut: next };
		for (const name of ["toggleShortcut", "nextShortcut"] as const) {
			if (deps.shortcuts.register(settings[name], actions[name])) registered.push(settings[name]);
			else unavailable.push(name);
		}
	}

	function state(): FloatingState {
		const { enabled, toggleShortcut, nextShortcut, quality, audio } = deps.read();
		return {
			enabled,
			toggleShortcut,
			nextShortcut,
			quality,
			audio,
			camera: current(),
			adjusting,
			unavailable: [...unavailable],
		};
	}

	return {
		start: register,
		state,
		hide,
		visible: () => win !== null,
		update(input: Partial<FloatingPreferences>) {
			const updated = { ...deps.read(), ...input };
			if (updated.toggleShortcut === updated.nextShortcut)
				throw new Error("Os dois atalhos precisam ser diferentes.");
			deps.write(updated);
			if (!updated.enabled) hide();
			register();
			deps.changed();
			return state();
		},
		adjust(on: boolean) {
			if (!on) {
				if (!adjusting) return;
				endAdjust();
				if (hideAfterAdjust) hide();
			} else if (!adjusting) {
				hideAfterAdjust = !win;
				show();
				if (!win) return;
				adjusting = true;
				(win as FloatingWindow).adjust(true);
			}
			deps.changed();
		},
		/** Monitors changed: go back to the saved place if it exists, or to a visible one. */
		reposition() {
			if (!adjusting) win?.place(deps.read().bounds);
		},
		dispose() {
			hide();
			disposed = true;
			release();
		},
	};
}
export type FloatingCamera = ReturnType<typeof createFloatingCamera>;
