import { locale, t } from "@shared/i18n";
import type { StreamStats } from "@shared/streamStats";
import type { CleanVideoStream } from "./cleanVideoStream";

/** Counters since the video opened. */
export interface Sample {
	at: number;
	mode: StreamStats["mode"];
	/** As it came: `video/H264`, `avc1.64001f`. */
	codec: string | null;
	bytes: number | null;
	frames: number | null;
	dropped: number | null;
	hardware: boolean | null;
}

export function codecName(raw: string | null): string | null {
	const name = raw?.replace(/^video\//i, "").split(/[.;]/)[0] ?? "";
	if (/^(h264|avc[13])$/i.test(name)) return "H.264";
	if (/^(h265|hvc1|hev1)$/i.test(name)) return "H.265";
	if (/^av0?1x?$/i.test(name)) return "AV1";
	return /^\w{1,12}$/.test(name) ? name.toUpperCase() : null;
}

/** The counters start over when the video changes from one kind of connection to another. */
export function compare(before: Sample | undefined, now: Sample): StreamStats {
	const seconds = before && before.mode === now.mode ? (now.at - before.at) / 1000 : 0;
	const rate = (key: "bytes" | "frames") => {
		const [old, current] = [before?.[key], now[key]];
		return seconds > 0 && old != null && current != null && current >= old ? (current - old) / seconds : null;
	};
	const [fps, bytes] = [rate("frames"), rate("bytes")];
	return {
		mode: now.mode,
		codec: codecName(now.codec),
		fps: fps && Math.round(fps * 10) / 10,
		mbps: bytes && Math.round((bytes * 8) / 10_000) / 100,
		dropped: now.dropped,
		hardware: now.hardware,
	};
}

export function describeStats({ mode, codec, fps, mbps, dropped, hardware }: StreamStats): string {
	const number = (value: number) => value.toLocaleString(locale(), { maximumFractionDigits: 2 });
	return [
		fps !== null && `${number(Math.round(fps))} fps`,
		mbps !== null && `${number(mbps)} Mbps`,
		codec,
		mode,
		dropped !== null && `${number(dropped)} ${dropped === 1 ? t("quadro perdido") : t("quadros perdidos")}`,
		hardware !== null && (hardware ? t("placa de vídeo") : t("processador")),
	]
		.filter(Boolean)
		.join(" · ");
}

const open = new Map<string, CleanVideoStream>();
/** Costs nothing until someone reads it. */
export function trackStream(cameraId: string, element: CleanVideoStream): () => void {
	open.set(cameraId, element);
	return () => {
		if (open.get(cameraId) === element) open.delete(cameraId);
	};
}

type InboundVideo = RTCInboundRtpStreamStats & { decoderImplementation?: string; powerEfficientDecoder?: boolean };

/** What the system answers about this format and size. The same video is asked about only once. */
const answers = new Map<string, Promise<boolean | null>>();
function usesHardware(type: "webrtc" | "media-source", contentType: string, { videoWidth, videoHeight }: HTMLVideoElement) {
	const key = `${type} ${contentType} ${videoWidth}x${videoHeight}`;
	let answer = answers.get(key);
	if (!answer) {
		const video = { contentType, width: videoWidth, height: videoHeight, bitrate: 4_000_000, framerate: 30 };
		answer = navigator.mediaCapabilities
			.decodingInfo({ type, video })
			.then(({ supported, powerEfficient }) => (supported ? powerEfficient : null))
			.catch(() => null);
		answers.set(key, answer);
	}
	return answer;
}

async function sample(element: CleanVideoStream): Promise<Sample | null> {
	const { video, pc, mseCodecs } = element;
	if (video.srcObject instanceof MediaStream && pc) {
		const report = await pc.getStats();
		const inbound = [...report.values()].find((entry) => entry.type === "inbound-rtp" && entry.kind === "video") as
			| InboundVideo
			| undefined;
		if (!inbound) return null;
		const codec = inbound.codecId ? report.get(inbound.codecId) : undefined;
		const mime: string | null = codec?.mimeType ?? null;
		return {
			at: inbound.timestamp,
			mode: "WebRTC",
			codec: mime,
			bytes: inbound.bytesReceived ?? null,
			frames: inbound.framesDecoded ?? null,
			dropped: inbound.framesDropped ?? null,
			hardware:
				inbound.powerEfficientDecoder ??
				(mime && video.videoWidth
					? await usesHardware("webrtc", codec.sdpFmtpLine ? `${mime};${codec.sdpFmtpLine}` : mime, video)
					: null),
		};
	}
	if (!video.videoWidth) {
		return video.poster
			? { at: performance.now(), mode: "JPEG", codec: null, bytes: null, frames: null, dropped: null, hardware: null }
			: null;
	}
	const codec = mseCodecs.match(/(?:avc[13]|hvc1|hev1|av01)[\w.]*/)?.[0] ?? null;
	const { totalVideoFrames, droppedVideoFrames } = video.getVideoPlaybackQuality();
	const { webkitVideoDecodedByteCount: bytes } = video as HTMLVideoElement & { webkitVideoDecodedByteCount?: number };
	const at = performance.now();
	return {
		at,
		mode: "MSE",
		codec,
		bytes: bytes ?? null,
		frames: totalVideoFrames,
		dropped: droppedVideoFrames,
		hardware: codec ? await usesHardware("media-source", `video/mp4; codecs="${codec}"`, video) : null,
	};
}

/** Each reading is compared with the previous one of the same video. */
export function createStatsReader() {
	const previous = new WeakMap<CleanVideoStream, Sample>();
	return async (): Promise<Record<string, StreamStats>> => {
		const entries = await Promise.all(
			[...open].map(async ([cameraId, element]) => {
				const now = await sample(element).catch(() => null);
				if (!now) return [];
				const stats = compare(previous.get(element), now);
				previous.set(element, now);
				return [[cameraId, stats] as const];
			}),
		);
		return Object.fromEntries(entries.flat());
	};
}
