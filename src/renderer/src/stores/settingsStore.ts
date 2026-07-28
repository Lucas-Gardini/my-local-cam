import { useCallback, useEffect, useState } from "react";
import type { AppPreferences, UpdatePreferencesInput } from "@shared/settings.types";

export function useSettings() {
	const [preferences, setPreferences] = useState<AppPreferences | null>(null);
	const [loading, setLoading] = useState(true);

	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const current = await window.myLocalCam.settings.getPreferences();
			setPreferences(current);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	const silentRefresh = useCallback(async () => {
		const current = await window.myLocalCam.settings.getPreferences();
		setPreferences(current);
	}, []);

	const updatePreferences = useCallback(async (input: UpdatePreferencesInput) => {
		const updated = await window.myLocalCam.settings.updatePreferences(input);
		setPreferences(updated);
	}, []);

	return { preferences, loading, refresh, silentRefresh, updatePreferences };
}
