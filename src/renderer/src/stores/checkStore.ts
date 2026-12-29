import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CheckResult } from "../lib/cameraSignal";

const VALID_FOR = 5 * 60 * 1000;

/** One short connection per camera, only when asked. The results expire. */
export function useChecks(cameras: CameraViewModel[]) {
	const [results, setResults] = useState<Record<string, CheckResult & { stream: string }>>({});
	const [checking, setChecking] = useState(false);
	const [error, setError] = useState("");
	const active = useRef(true);
	const expiry = useRef<number>();
	useEffect(() => {
		active.current = true;
		return () => {
			active.current = false;
			window.clearTimeout(expiry.current);
		};
	}, []);

	async function run() {
		window.clearTimeout(expiry.current);
		setResults({});
		setError("");
		setChecking(true);
		try {
			for (const { id, enabled, lowStreamName } of cameras) {
				if (!enabled) continue;
				const result = await window.myLocalCam.cameras.check(id);
				if (!active.current) return;
				setResults((current) => ({ ...current, [id]: { ...result, stream: lowStreamName } }));
			}
		} catch {
			if (active.current) setError(t("Não foi possível concluir a verificação. Tente novamente."));
		} finally {
			if (active.current) {
				setChecking(false);
				expiry.current = window.setTimeout(() => setResults({}), VALID_FOR);
			}
		}
	}

	/** The stream name changes with the source, so an edited camera loses its result. */
	const resultOf = useCallback(
		(camera: CameraViewModel): CheckResult | undefined => {
			const result = results[camera.id];
			return result?.stream === camera.lowStreamName ? result : undefined;
		},
		[results],
	);
	return { run, checking, error, resultOf };
}
