export const CLIP_LIMIT_SECONDS = 300;

export type ClipState = {
	/** While it records. */
	current: { cameraId: string; seconds: number } | null;
	/** How the last one ended. The number changes with each one. */
	last: { id: number; cameraId: string; saved: boolean; message: string } | null;
};
