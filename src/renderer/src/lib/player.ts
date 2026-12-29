import { t } from "@shared/i18n";
import type { AppPreferences, CameraQuality } from "@shared/settings.types";
import type { FailureReason } from "@shared/streamFailure";
import { createOutage, type Outage } from "./outage";
import type { PasswordGuard } from "./passwordGuard";
import { describeFailure } from "./streamFailure";

export type PlayerState = {
	status:
		| "connecting"
		| "online"
		| "offline"
		| "reconnecting"
		| "stalled"
		| "idle";
	attempts: number;
	resolution: string | null;
	lastFailure: string | null;
	/** Why there is no video now. */
	reason: FailureReason | null;
	/** performance.now() of the last frame, or of the first attempt if there was none. */
	downSince: number | null;
};
export type StreamEvents = {
	frame(resolution: string | null): void;
	lost(reason?: FailureReason): void;
};
const RETRY = 15_000;
/** After the computer wakes up, the network takes a few seconds to come back. */
const WAKING = 30_000;
const WAKING_RETRY = 3000;
const players = new Map<PlayerState, { retry(): void; wake(): void }>();
export function getPlayerDiagnostics() {
	return Array.from(players.keys(), (state) => ({ ...state }));
}
export function retryOffline() {
	let count = 0;
	for (const [state, { retry }] of players) {
		if (state.status === "offline") {
			retry();
			count++;
		}
	}
	return count;
}
/** Back from sleep: every connection is dead, even the ones that still look alive. */
export function reconnectAll() {
	for (const { wake } of players.values()) wake();
}
export function startPlayer(
	open: (events: StreamEvents) => () => void,
	notify: (state: PlayerState) => void,
	outage: Outage = createOutage(),
	guard?: PasswordGuard,
) {
	const state: PlayerState = {
		status: "connecting",
		resolution: null,
		lastFailure: null,
		reason: null,
		attempts: 0,
		downSince: null,
	};
	let generation = 0;
	let visible = true;
	let disposed = false;
	let deadline: ReturnType<typeof setTimeout> | undefined;
	let suspend: ReturnType<typeof setTimeout> | undefined;
	let close: (() => void) | undefined;
	let lastFrame = 0;
	let wakingUntil = 0;

	function publish(
		status: PlayerState["status"],
		resolution: string | null = null,
	) {
		state.status = status;
		state.resolution = resolution;
		state.downSince = status === "online" ? null : outage.since;
		notify({ ...state });
	}
	function stop() {
		++generation;
		clearTimeout(deadline);
		close?.();
		close = undefined;
	}
	function fail(frozen: boolean, expired = false, reason: FailureReason | null = null) {
		stop();
		if (reason === "authentication") {
			guard?.refused();
			hold();
			return;
		}
		guard?.clear();
		outage.fail();
		state.attempts++;
		state.reason = reason;
		state.lastFailure =
			reason && reason !== "unknown"
				? describeFailure(state, "high").title
				: frozen
					? t("Vídeo parado")
					: t("Sem conexão ou sem quadros");
		const format = reason === "unsupported-codec";
		const waking = performance.now() < wakingUntil;
		publish(
			(state.attempts >= 3 && !waking) || format ? "offline" : frozen ? "stalled" : "reconnecting",
		);
		if (visible) {
			if (expired) connect();
			// Only a change in the camera's settings solves it.
			else deadline = setTimeout(connect, format ? RETRY * 4 : waking ? WAKING_RETRY : RETRY);
		}
	}
	/** Refused password: no connection until the guard allows it. Another window may allow it sooner. */
	function hold() {
		stop();
		outage.fail();
		if (state.status !== "offline" || state.reason !== "authentication") {
			state.attempts++;
			state.reason = "authentication";
			state.lastFailure = describeFailure(state, "high").title;
			publish("offline");
		}
		if (visible) deadline = setTimeout(connect, Math.min(RETRY, guard?.remaining() || RETRY));
	}
	function check() {
		const remaining = 15000 - (performance.now() - lastFrame);
		if (remaining > 0) deadline = setTimeout(check, remaining);
		else fail(state.status === "online", true);
	}
	function watch() {
		lastFrame = performance.now();
		deadline = setTimeout(check, 15000);
	}
	function connect() {
		if (disposed || !visible) return;
		stop();
		const current = generation;
		outage.attempt();
		if (guard?.remaining()) return hold();
		guard?.claim();
		if (!state.attempts) publish("connecting");
		watch();
		const cleanup = open({
			frame(resolution) {
				if (current !== generation) return;
				lastFrame = performance.now();
				outage.frame();
				if (state.status === "online" && resolution === state.resolution)
					return;
				state.attempts = 0;
				state.reason = null;
				guard?.clear();
				publish("online", resolution);
			},
			lost(reason) {
				if (current === generation) fail(false, false, reason);
			},
		});
		if (current === generation) close = cleanup;
		else cleanup();
	}
	function retry() {
		if (!visible || disposed) return;
		state.attempts = 0;
		connect();
	}
	players.set(state, {
		retry() {
			guard?.clear();
			retry();
		},
		wake() {
			wakingUntil = performance.now() + WAKING;
			if (visible) retry();
			else stop(); // opens again when it comes into view
		},
	});
	connect();
	return {
		visible(next: boolean) {
			if (disposed || next === visible) return;
			visible = next;
			clearTimeout(deadline);
			clearTimeout(suspend);
			if (!next) {
				suspend = setTimeout(() => {
					stop();
					outage.pause();
					publish("idle");
				}, 5000);
			} else if (close) watch();
			else retry();
		},
		dispose() {
			disposed = true;
			players.delete(state);
			clearTimeout(suspend);
			stop();
			outage.pause();
		},
	};
}

/** In "auto", SD by default already is the light setting; adapting would raise the expanded camera to HD. */
export function adaptiveNow(
	p: Pick<AppPreferences, "adaptive" | "gpuBusy" | "defaultQuality"> | null,
): boolean {
	if (p?.adaptive === "auto") return p.gpuBusy && p.defaultQuality === "high";
	return !!p?.adaptive;
}

export function chooseQuality(
	defaultQuality: CameraQuality,
	adaptive: boolean,
	expanded: boolean,
	manual?: CameraQuality,
	/** Too small on screen for HD to make a difference. */
	small = false,
) {
	if (manual) return manual;
	if (adaptive) return expanded ? "high" : "low";
	return small && !expanded ? "low" : defaultQuality;
}

type AudioTarget = Pick<HTMLVideoElement, "muted">;
let audible: AudioTarget | undefined;
export function releaseAudio(video: AudioTarget) {
	video.muted = true;
	if (audible === video) audible = undefined;
}
export function toggleAudio(video: AudioTarget) {
	const mute = !video.muted;
	if (audible) releaseAudio(audible);
	if (!mute) {
		audible = video;
		video.muted = false;
	}
}
