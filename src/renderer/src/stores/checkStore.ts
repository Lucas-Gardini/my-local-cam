import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CheckResult } from "../lib/cameraSignal";
import { type ChecksState, createChecks } from "../lib/checks";
import { createPasswordGuard } from "../lib/passwordGuard";

/** Here, and not in the page, so the results outlive it for a few minutes. */
export function useChecks(cameras: CameraViewModel[]) {
	const [{ results, checking, failed }, setState] = useState<ChecksState>({ results: {}, checking: false, failed: false });
	const checks = useMemo(
		() =>
			createChecks({
				check: (id) => window.myLocalCam.cameras.check(id),
				guard: ({ id, lowStreamName, highStreamName }) => createPasswordGuard(id, `${lowStreamName} ${highStreamName}`),
				onChange: setState,
			}),
		[],
	);
	useEffect(() => checks.cameras(cameras), [checks, cameras]);
	useEffect(() => () => checks.dispose(), [checks]);

	const resultOf = useCallback(
		(camera: CameraViewModel): CheckResult | undefined => {
			const result = results[camera.id];
			return result?.stream === camera.lowStreamName ? result : undefined;
		},
		[results],
	);
	return {
		run: checks.run,
		stop: checks.stop,
		checking,
		error: failed ? t("Não foi possível concluir a verificação. Tente novamente.") : "",
		resultOf,
	};
}
