import { useCallback, useEffect, useState } from "react";
import type { AppPreferences, UpdatePreferencesInput } from "@shared/settings.types";

export function useSettings() {
	const [preferences, setPreferences] = useState<AppPreferences | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const current = await window.myLocalCam.settings.getPreferences();
			setPreferences(current);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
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

	return { preferences, loading, error, refresh, silentRefresh, updatePreferences };
}
