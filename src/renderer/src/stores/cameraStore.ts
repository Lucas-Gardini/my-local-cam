import { useCallback, useEffect, useState } from "react";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { Orientation } from "@shared/orientation";

export function useCameras() {
	const [cameras, setCameras] = useState<CameraViewModel[]>([]);
	const [loading, setLoading] = useState(true);

	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const list = await window.myLocalCam.cameras.list();
			setCameras(list);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		// Without the server there is no list, and the screen already says so.
		void refresh().catch(() => {});
	}, [refresh]);

	const setFitMode = useCallback(async (id: string, fitMode: CameraFitMode) => {
		const updated = await window.myLocalCam.cameras.setFitMode(id, fitMode);
		setCameras((current) => current.map((camera) => (camera.id === id ? updated : camera)));
	}, []);

	const setOrientation = useCallback(async (id: string, orientation: Orientation) => {
		const updated = await window.myLocalCam.cameras.setOrientation(id, orientation);
		setCameras((current) => current.map((camera) => (camera.id === id ? updated : camera)));
	}, []);

	const reorder = useCallback(
		async (ids: string[]) => {
			// Shown at once, so the next key press starts from the new place.
			setCameras((current) => ids.flatMap((id) => current.find((camera) => camera.id === id) ?? []));
			try {
				await window.myLocalCam.cameras.reorder(ids);
			} catch (error) {
				await refresh();
				throw error;
			}
		},
		[refresh],
	);

	const activate = useCallback(
		async (id: string) => {
			const result = await window.myLocalCam.cameras.setEnabled(id, true);
			if (result.state === "rejected") throw new Error(result.message);
			await refresh();
		},
		[refresh],
	);

	return { cameras, loading, refresh, setFitMode, setOrientation, reorder, activate };
}
