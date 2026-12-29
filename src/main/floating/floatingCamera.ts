import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import {
	FLOATING_MIN_SIZE,
	type FloatingBounds,
	type FloatingPreferences,
	type FloatingShortcut,
	type FloatingState,
	type StoredFloating,
} from "@shared/floating.types";

export interface FloatingWindow {
	/** While adjusting, the window takes the mouse and the focus. Otherwise clicks go through it. */
	adjust(on: boolean): void;
	bounds(): FloatingBounds;
	place(saved: FloatingBounds | undefined): void;
	/** From 0 to 1. */
	fade(opacity: number): void;
	close(): void;
}

interface Dependencies {
	read(): StoredFloating;
	write(value: StoredFloating): void;
	cameras(): CameraViewModel[];
	isLocked(): boolean;
	changed(): void;
	fadeable: boolean;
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

	/** Null until something changes here. The rotation does not write to the disk. */
	let at: string | null = null;
	let timer: NodeJS.Timeout | undefined;

	/** Fixed groups, so each camera shows once per round. The last one may have fewer. */
	function groups() {
		const { skip, together } = deps.read();
		const cameras = deps.cameras().filter((camera) => camera.enabled && !skip.includes(camera.id));
		return Array.from({ length: Math.ceil(cameras.length / together) }, (_, index) =>
			cameras.slice(index * together, (index + 1) * together),
		);
	}
	function currentIndex(all: CameraViewModel[][]) {
		const first = at ?? deps.read().cameraId;
		return Math.max(0, all.findIndex((group) => group.some((camera) => camera.id === first)));
	}
	function current(): CameraViewModel[] {
		const all = groups();
		return all[currentIndex(all)] ?? [];
	}
	function advance() {
		const all = groups();
		if (all.length < 2) return false;
		at = all[(currentIndex(all) + 1) % all.length][0].id;
		return true;
	}
	/** Starts counting again. */
	function rotate() {
		clearTimeout(timer);
		const { rotation } = deps.read();
		if (!win || !rotation) return;
		timer = setTimeout(() => {
			if (!adjusting && advance()) deps.changed();
			rotate();
		}, rotation * 1000);
	}

	function show() {
		if (win || disposed || deps.isLocked() || !deps.read().enabled) return;
		win = deps.open(deps.read().bounds, () => {
			win = null;
			adjusting = false;
			clearTimeout(timer);
			deps.changed();
		});
		fade();
		rotate();
	}
	function fade() {
		if (deps.fadeable) win?.fade(deps.read().opacity / 100);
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
		if (!win || !advance()) return;
		deps.write({ ...deps.read(), cameraId: at });
		rotate();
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
		const { cameraId: _first, bounds: _bounds, ...preferences } = deps.read();
		return {
			...preferences,
			cameras: current(),
			fadeable: deps.fadeable,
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
				throw new Error(t("Os dois atalhos precisam ser diferentes."));
			deps.write(updated);
			if (!updated.enabled) hide();
			register();
			fade();
			rotate();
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
		nudge(dx: number, dy: number, resize: boolean) {
			if (!win || !adjusting) return;
			const { x, y, width, height } = win.bounds();
			win.place(
				resize
					? {
							x,
							y,
							width: Math.max(FLOATING_MIN_SIZE.width, width + dx),
							height: Math.max(FLOATING_MIN_SIZE.height, height + dy),
						}
					: { x: x + dx, y: y + dy, width, height },
			);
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
