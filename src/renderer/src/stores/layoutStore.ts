import { useCallback, useEffect, useState } from "react";
import type { CameraLayout } from "@shared/layout.types";

export function useLayouts(auxiliary = false) {
	const [layouts, setLayouts] = useState<CameraLayout[]>([]);
	const [selected, setSelected] = useState<CameraLayout | null>(null);
	const [loading, setLoading] = useState(true);

	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const [list, current, own] = await Promise.all([
				window.myLocalCam.layouts.list(),
				window.myLocalCam.layouts.getSelected(),
				auxiliary ? window.myLocalCam.session.windowLayout() : null,
			]);
			setLayouts(list);
			setSelected((prev) => list.find((l) => auxiliary && l.id === (prev?.id ?? own)) ?? current);
		} finally {
			setLoading(false);
		}
	}, [auxiliary]);

	useEffect(() => {
		void refresh().catch(() => {});
	}, [refresh]);

	const selectLayout = useCallback(
		async (id: string, remember = true) => {
			if (!auxiliary) await window.myLocalCam.layouts.select(id);
			else if (remember) await window.myLocalCam.session.rememberLayout(id);
			const chosen = layouts.find((layout) => layout.id === id);
			if (chosen) setSelected(chosen);
			else await refresh();
		},
		[auxiliary, layouts, refresh],
	);

	const saveLayout = useCallback(
		async (layout: CameraLayout) => {
			// Shown before it is stored, so the next change does not start from the old layout.
			setLayouts((prev) => prev.map((item) => (item.id === layout.id ? layout : item)));
			setSelected((prev) => (prev?.id === layout.id ? layout : prev));
			try {
				await window.myLocalCam.layouts.update(layout);
			} catch (error) {
				await refresh();
				throw error;
			}
		},
		[refresh],
	);

	const createLayout = useCallback(
		async (name: string) => {
			const layout = await window.myLocalCam.layouts.create({ name });
			await refresh();
			return layout;
		},
		[refresh],
	);

	const duplicateLayout = useCallback(
		async (id: string) => {
			await window.myLocalCam.layouts.duplicate(id);
			await refresh();
		},
		[refresh],
	);

	const removeLayout = useCallback(
		async (id: string) => {
			await window.myLocalCam.layouts.remove(id);
			await refresh();
		},
		[refresh],
	);

	return {
		layouts,
		selected,
		loading,
		refresh,
		selectLayout,
		saveLayout,
		createLayout,
		duplicateLayout,
		removeLayout,
	};
}
