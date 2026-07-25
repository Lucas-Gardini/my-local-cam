import { useCallback, useEffect, useState } from "react";
import type { CameraViewModel } from "@shared/camera.types";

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

	return { cameras, loading, refresh };
}
