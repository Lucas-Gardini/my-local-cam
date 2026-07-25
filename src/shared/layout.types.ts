export interface CameraLayoutTile {
	id: string;
	cameraId: string;
	x: number;
	y: number;
	width: number;
	height: number;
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
