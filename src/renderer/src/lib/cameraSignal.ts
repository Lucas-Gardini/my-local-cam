import { t } from "@shared/i18n";
import type { PlayerState } from "./player";

/** What the camera list, the sidebar and the editor show. */
export type CameraSignal = "online" | "offline" | "connecting" | "unverified" | "paused";
export interface CheckResult {
	ok: boolean;
	message: string;
}

export const signalLabels: Record<CameraSignal, string> = {
	online: t("Ao vivo"),
	offline: t("Sem sinal"),
	connecting: t("Conectando"),
	unverified: t("Não verificada"),
	paused: t("Pausada"),
};

/** An open video knows better than a check. Without either, nothing can be said about the camera. */
export function cameraSignal(state?: PlayerState, check?: CheckResult, enabled = true): CameraSignal {
	if (!enabled) return "paused";
	if (state && state.status !== "idle") {
		if (state.status === "online") return "online";
		return state.status === "offline" || state.status === "stalled" ? "offline" : "connecting";
	}
	if (check) return check.ok ? "online" : "offline";
	return "unverified";
}

export function countSignals(signals: CameraSignal[]) {
	const count = (signal: CameraSignal) => signals.filter((value) => value === signal).length;
	return { online: count("online"), unverified: count("unverified"), total: signals.length - count("paused") };
}
export type SignalCount = ReturnType<typeof countSignals>;

/** `null` means the video was closed. */
export function trackStatus(
	statuses: Record<string, PlayerState>,
	cameraId: string,
	state: PlayerState | null,
): Record<string, PlayerState> {
	const current = statuses[cameraId];
	if (!state) {
		if (!current) return statuses;
		const { [cameraId]: _, ...rest } = statuses;
		return rest;
	}
	if (
		current &&
		current.status === state.status &&
		current.attempts === state.attempts &&
		current.resolution === state.resolution &&
		current.lastFailure === state.lastFailure &&
		current.reason === state.reason
	)
		return statuses;
	return { ...statuses, [cameraId]: state };
}
