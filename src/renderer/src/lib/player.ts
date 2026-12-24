import type { AppPreferences, CameraQuality } from "@shared/settings.types";
import { createOutage, type Outage } from "./outage";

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
	/** performance.now() of the last frame, or of the first attempt if there was none. */
	downSince: number | null;
};
export type StreamEvents = {
	frame(resolution: string | null): void;
	lost(): void;
};
const players = new Map<PlayerState, () => void>();
export function getPlayerDiagnostics() {
	return Array.from(players.keys(), (state) => ({ ...state }));
}
export function retryOffline() {
	let count = 0;
	for (const [state, retry] of players) {
		if (state.status === "offline") {
			retry();
			count++;
		}
	}
	return count;
}
export function startPlayer(
	open: (events: StreamEvents) => () => void,
	notify: (state: PlayerState) => void,
	outage: Outage = createOutage(),
) {
	const state: PlayerState = {
		status: "connecting",
		resolution: null,
		lastFailure: null,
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
	function fail(frozen: boolean, expired = false) {
		stop();
		outage.fail();
		state.attempts++;
		state.lastFailure = frozen ? "Vídeo parado" : "Sem conexão ou sem quadros";
		publish(
			state.attempts >= 3 ? "offline" : frozen ? "stalled" : "reconnecting",
		);
		if (visible) {
			if (expired) connect();
			else deadline = setTimeout(connect, 15000);
		}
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
				publish("online", resolution);
			},
			lost() {
				if (current === generation) fail(false);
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
	players.set(state, retry);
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
) {
	return manual ?? (adaptive ? (expanded ? "high" : "low") : defaultQuality);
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
