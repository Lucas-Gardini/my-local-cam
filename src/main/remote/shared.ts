import type { CameraLayout } from "@shared/layout.types";

interface Entry {
	id: string;
	enabled: boolean;
}

/** Starts with the cameras in use now. A paused one is not on the screen, so its choice is kept. */
export function chosenCameras(input: string[] | undefined, current: string[] | null, cameras: Entry[]): string[] {
	if (!input) return current ?? cameras.filter((camera) => camera.enabled).map((camera) => camera.id);
	const paused = cameras.filter((camera) => !camera.enabled && current?.includes(camera.id));
	return [...new Set([...input, ...paused.map((camera) => camera.id)])];
}

export function allowedCameras<T extends { id: string }>(shared: T[], { cameraIds }: { cameraIds?: string[] }): T[] {
	return cameraIds ? shared.filter(({ id }) => cameraIds.includes(id)) : shared;
}

/** Null means all of them. A camera out of the screen now, as a paused one, keeps its choice. */
export function chosenForDevice(input: string[] | null, current: string[] | undefined, listed: string[]) {
	return input ? [...new Set([...input, ...(current ?? []).filter((id) => !listed.includes(id))])] : undefined;
}

export interface RemoteLayout {
	id: string;
	name: string;
	tiles: { camera: string; x: number; y: number; width: number; height: number }[];
}
/** Only with the cameras this device may see. */
export function remoteLayouts(layouts: CameraLayout[], cameras: { id: string }[]): RemoteLayout[] {
	const allowed = new Set(cameras.map(({ id }) => id));
	return layouts
		.map(({ id, name, tiles }) => ({
			id,
			name,
			tiles: tiles
				.filter(({ cameraId }) => allowed.has(cameraId))
				.map(({ cameraId, x, y, width, height }) => ({ camera: cameraId, x, y, width, height })),
		}))
		.filter(({ tiles }) => tiles.length);
}
