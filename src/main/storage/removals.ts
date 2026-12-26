import type { Camera } from "@shared/camera.types";
import type { CameraLayout, CameraLayoutTile } from "@shared/layout.types";
import { applicationStore } from "./applicationStore";

/** Longer than the notice on screen, so its last moment still works. */
export const REMOVAL_WINDOW = 15000;

type Tiles = Map<string, { index: number; tile: CameraLayoutTile }>;
interface RemovedCamera {
	camera: Camera;
	index: number;
	/** Where the camera was, by layout ID. */
	tiles: Tiles;
}
interface RemovedLayout {
	layout: CameraLayout;
	index: number;
	/** The layout that took its place, if it was the selected one. */
	replacement?: string | null;
}

const insert = <T>(items: T[], index: number, item: T) => [
	...items.slice(0, index),
	item,
	...items.slice(index),
];

/** Holds what was just removed, in memory only: the password never goes back to the renderer. */
class Removals<T> {
	private entries = new Map<string, { value: T; timer: ReturnType<typeof setTimeout> }>();
	get = (id: string) => this.entries.get(id)?.value;
	add(id: string, value: T) {
		this.take(id);
		const timer = setTimeout(() => this.entries.delete(id), REMOVAL_WINDOW);
		this.entries.set(id, { value, timer });
	}
	take(id: string) {
		const entry = this.entries.get(id);
		clearTimeout(entry?.timer);
		this.entries.delete(id);
		return entry?.value;
	}
	clear() {
		for (const id of [...this.entries.keys()]) this.take(id);
	}
}

const cameras = new Removals<RemovedCamera>();
const layouts = new Removals<RemovedLayout>();

function putBack(layout: CameraLayout, tiles: Tiles): CameraLayout {
	const saved = tiles.get(layout.id);
	return saved ? { ...layout, tiles: insert(layout.tiles, saved.index, saved.tile) } : layout;
}

export const removals = {
	removeCamera(id: string) {
		const all = applicationStore.getCameras();
		const index = all.findIndex((camera) => camera.id === id);
		const tiles: Tiles = new Map();
		for (const layout of applicationStore.getLayouts()) {
			const position = layout.tiles.findIndex((tile) => tile.cameraId === id);
			if (position >= 0) tiles.set(layout.id, { index: position, tile: layout.tiles[position] });
		}
		applicationStore.removeCamera(id);
		if (index >= 0) cameras.add(id, { camera: all[index], index, tiles });
	},

	restoreCamera(id: string): boolean {
		const removed = cameras.get(id);
		if (!removed) return false;
		applicationStore.importPlaintext({
			cameras: insert(applicationStore.getCameras(), removed.index, removed.camera),
			layouts: applicationStore.getLayouts().map((layout) => putBack(layout, removed.tiles)),
			selectedLayoutId: applicationStore.getSelectedLayoutId(),
		});
		cameras.take(id);
		// A layout removed after the camera can still come back, and must bring it along.
		for (const layoutId of removed.tiles.keys()) {
			const waiting = layouts.get(layoutId);
			if (waiting) waiting.layout = putBack(waiting.layout, removed.tiles);
		}
		return true;
	},

	removeLayout(id: string) {
		const all = applicationStore.getLayouts();
		const index = all.findIndex((layout) => layout.id === id);
		if (index < 0) return;
		const remaining = all.filter((layout) => layout.id !== id);
		const removed: RemovedLayout = { layout: all[index], index };
		applicationStore.setLayouts(remaining);
		if (applicationStore.getSelectedLayoutId() === id) {
			removed.replacement = remaining[0]?.id ?? null;
			applicationStore.setSelectedLayoutId(removed.replacement);
		}
		layouts.add(id, removed);
	},

	restoreLayout(id: string): boolean {
		const removed = layouts.get(id);
		if (!removed) return false;
		const known = new Set(applicationStore.getCameras().map((camera) => camera.id));
		const { layout } = removed;
		for (const [index, tile] of layout.tiles.entries()) {
			// A camera removed after the layout can still come back to its place here.
			if (!known.has(tile.cameraId)) cameras.get(tile.cameraId)?.tiles.set(id, { index, tile });
		}
		const tiles = layout.tiles.filter((tile) => known.has(tile.cameraId));
		applicationStore.setLayouts(insert(applicationStore.getLayouts(), removed.index, { ...layout, tiles }));
		if (removed.replacement !== undefined && applicationStore.getSelectedLayoutId() === removed.replacement)
			applicationStore.setSelectedLayoutId(id);
		layouts.take(id);
		return true;
	},

	/** Locking or restoring a backup: nothing removed before it may come back. */
	clear() {
		cameras.clear();
		layouts.clear();
	},
};
