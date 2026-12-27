import { useCallback, useEffect, useState } from "react";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";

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
		void refresh();
	}, [refresh]);

	const setFitMode = useCallback(async (id: string, fitMode: CameraFitMode) => {
		const updated = await window.myLocalCam.cameras.setFitMode(id, fitMode);
		setCameras((current) => current.map((camera) => (camera.id === id ? updated : camera)));
	}, []);

	const activate = useCallback(
		async (id: string) => {
			const result = await window.myLocalCam.cameras.setEnabled(id, true);
			if (result.state === "rejected") throw new Error(result.message);
			await refresh();
		},
		[refresh],
	);

	return { cameras, loading, refresh, setFitMode, activate };
}
