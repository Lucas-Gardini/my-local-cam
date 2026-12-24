import type { CameraFitMode } from "@shared/camera.types";
import { useLayoutEffect, useRef } from "react";
import { CLEAN_VIDEO_STREAM_TAG, type CleanVideoStream } from "../lib/cleanVideoStream";
import { outageFor } from "../lib/outage";
import { type PlayerState, releaseAudio, startPlayer } from "../lib/player";

interface CameraPlayerProps {
	cameraId: string;
	baseUrl: string;
	streamName: string;
	fitMode: CameraFitMode;
	covered: boolean;
	onState: (state: PlayerState) => void;
	onMedia: (video: HTMLVideoElement | null) => void;
	onAudio: (enabled: boolean) => void;
	onMuted: (muted: boolean) => void;
}

export function CameraPlayer({
	cameraId,
	baseUrl,
	streamName,
	fitMode,
	covered,
	onState,
	onMedia,
	onAudio,
	onMuted,
}: CameraPlayerProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const visibility = useRef<(covered: boolean) => void>();
	const fit = useRef(fitMode);
	const media = useRef<HTMLVideoElement | null>(null);
	useLayoutEffect(() => {
		fit.current = fitMode;
		if (media.current) media.current.style.objectFit = fitMode;
	}, [fitMode]);
	useLayoutEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const player = startPlayer((events) => {
			const element = document.createElement(CLEAN_VIDEO_STREAM_TAG) as CleanVideoStream;
			element.style.cssText = "width:100%;height:100%;display:block";
			container.appendChild(element);
			const video = element.video;
			media.current = video;
			video.style.objectFit = fit.current;
			const listeners = new AbortController();
			const options = { signal: listeners.signal };
			element.addEventListener("streamlost", events.lost, options);
			element.addEventListener("posterframe", () => events.frame(null), options);
			video.addEventListener("volumechange", () => onMuted(video.muted), options);
			video.addEventListener("error", events.lost, options);
			let hasAudio = false;
			function frame() {
				if (!element.isConnected) return;
				const stream = video.srcObject;
				const decoded =
					(video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number })
						.webkitAudioDecodedByteCount ?? 0;
				const audio =
					stream instanceof MediaStream
						? stream.getAudioTracks().some((track) => track.readyState === "live" && !track.muted)
						: /mp4a|flac|opus/i.test(element.mseCodecs) || decoded > 0;
				if (audio !== hasAudio) {
					hasAudio = audio;
					onAudio(audio);
					if (!audio) releaseAudio(video);
				}
				if (video.videoWidth && video.videoHeight) {
					if (!ready) {
						onMedia(video);
						ready = true;
					}
					events.frame(`${video.videoWidth}×${video.videoHeight}`);
				}
				callback = video.requestVideoFrameCallback(frame);
			}
			let ready = false;
			let callback = video.requestVideoFrameCallback(frame);
			element.src = `${baseUrl}/api/ws?src=${encodeURIComponent(streamName)}`;
			return () => {
				listeners.abort();
				video.cancelVideoFrameCallback(callback);
				releaseAudio(video);
				media.current = null;
				onMedia(null);
				onAudio(false);
				onMuted(true);
				element.remove();
				if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
				element.ondisconnect();
				video.removeAttribute("src");
				video.load();
			};
		}, onState, outageFor(cameraId));

		let intersecting = true;
		let obscured = false;
		const refresh = () => player.visible(!document.hidden && intersecting && !obscured);
		visibility.current = (value) => {
			obscured = value;
			refresh();
		};
		const observer = new IntersectionObserver((entries) => {
			for (const entry of entries) intersecting = entry.isIntersecting;
			refresh();
		});
		observer.observe(container);
		document.addEventListener("visibilitychange", refresh);
		refresh();
		return () => {
			visibility.current = undefined;
			observer.disconnect();
			document.removeEventListener("visibilitychange", refresh);
			player.dispose();
		};
	}, [cameraId, baseUrl, streamName, onState, onMedia, onAudio, onMuted]);
	useLayoutEffect(() => visibility.current?.(covered));
	return <div ref={containerRef} className="h-full w-full" />;
}
