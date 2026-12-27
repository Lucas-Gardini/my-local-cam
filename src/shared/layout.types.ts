import type { CameraQuality } from "./settings.types";

export interface CameraLayoutTile {
	id: string;
	cameraId: string;
	x: number;
	y: number;
	width: number;
	height: number;
	/** Chosen by hand for this camera in this layout. Absent follows the settings. */
	quality?: CameraQuality;
}

export interface CameraLayout {
	id: string;
	name: string;
	columns: number;
	rowHeight: number;
	tiles: CameraLayoutTile[];
	createdAt: string;
	updatedAt: string;
}

export interface CreateLayoutInput {
	name: string;
	columns?: number;
	rowHeight?: number;
}
