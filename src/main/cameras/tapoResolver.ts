import { t } from "@shared/i18n";
import type { ImportedCamera } from "@shared/camera.types";
import { buildTapoUrl, parseTapoAddress } from "@shared/tapo";
import { CameraError } from "./destinations";
import type { ResolvedPair } from "./xmResolver";

/** Resolves native `tapo://host[:port]` addresses to subtype 1 (SD) and subtype 0 (HD). */
export function resolveTapoCamera(camera: ImportedCamera): ResolvedPair {
	const address = parseTapoAddress(camera.xaddrs);
	if (!camera.password) {
		throw new CameraError(t("Informe a senha da conta Tapo."));
	}
	return {
		lowSource: buildTapoUrl({
			...address,
			username: camera.username,
			password: camera.password,
			subtype: 1,
		}),
		highSource: buildTapoUrl({
			...address,
			username: camera.username,
			password: camera.password,
			subtype: 0,
		}),
	};
}
