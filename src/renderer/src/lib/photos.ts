import { t } from "@shared/i18n";
export interface PhotoResult {
	saved: number;
	failed: number;
	message?: string;
	/** Replaces the count, as for a video clip. */
	text?: string;
}

const cameras = new Map<string, () => Promise<Blob>>();

/** Only while the camera has a picture on screen. Returns the function that takes it away. */
export function registerPhoto(cameraId: string, take: () => Promise<Blob>) {
	cameras.set(cameraId, take);
	return () => {
		if (cameras.get(cameraId) === take) cameras.delete(cameraId);
	};
}

export async function photographAll(save: (cameraId: string, picture: Blob) => Promise<void>): Promise<PhotoResult> {
	const results = await Promise.allSettled([...cameras].map(async ([id, take]) => save(id, await take())));
	const failed = results.filter((result) => result.status === "rejected");
	const reason = failed[0]?.reason as Error | undefined;
	return {
		saved: results.length - failed.length,
		failed: failed.length,
		...(reason?.message && { message: reason.message }),
	};
}

/** False without a folder: the user is then asked where to save. */
export async function savePicture(cameraId: string, picture: Blob): Promise<boolean> {
	const result = await window.myLocalCam.photos.save(cameraId, new Uint8Array(await picture.arrayBuffer()));
	if (result.state === "failed") throw new Error(result.message);
	return result.state === "saved";
}

const listeners = new Set<(result: PhotoResult) => void>();
export function onPhotos(listener: (result: PhotoResult) => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
export function announcePhotos(result: PhotoResult) {
	for (const listener of listeners) listener(result);
}

export async function photographAllToFolder(): Promise<void> {
	const { photoFolder } = await window.myLocalCam.settings.getPreferences();
	if (!photoFolder && !(await window.myLocalCam.photos.chooseFolder())) return;
	announcePhotos(
		await photographAll(async (id, picture) => {
			if (!(await savePicture(id, picture))) throw new Error(t("Escolha uma pasta de fotos em Ajustes."));
		}),
	);
}
