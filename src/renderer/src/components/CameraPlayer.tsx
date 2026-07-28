import { useEffect, useRef } from "react";
import type { CameraFitMode } from "@shared/camera.types";
import { CLEAN_VIDEO_STREAM_TAG } from "../lib/cleanVideoStream";
import type { VideoRTC } from "../lib/video-rtc.js";

interface CameraPlayerProps {
	baseUrl: string;
	streamName: string;
	reloadKey: number;
	fitMode: CameraFitMode;
	onLoad?: () => void;
}

function toWsUrl(baseUrl: string, streamName: string): string {
	const wsBase = baseUrl.replace(/^http/, "ws");
	return `${wsBase}/api/ws?src=${encodeURIComponent(streamName)}`;
}

export function CameraPlayer({ baseUrl, streamName, reloadKey, fitMode, onLoad }: CameraPlayerProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const playerRef = useRef<VideoRTC | null>(null);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const element = document.createElement(CLEAN_VIDEO_STREAM_TAG) as VideoRTC;
		playerRef.current = element;
		element.mode = "webrtc,mse,hls,mjpeg";
		element.style.width = "100%";
		element.style.height = "100%";
		element.style.display = "block";

		// Must be in the DOM before setting `src` — VideoRTC only creates the
		// underlying <video> (and starts connecting) once `isConnected` is true.
		container.appendChild(element);
		element.video.style.objectFit = fitMode;
		element.src = toWsUrl(baseUrl, streamName);

		if (onLoad) {
			element.video.addEventListener("loadeddata", onLoad, { once: true });
		}

		return () => {
			if (playerRef.current === element) playerRef.current = null;
			container.removeChild(element);
		};
		// `onLoad` is intentionally excluded: CameraCard passes a fresh closure
		// each render, and re-running this effect on every render would tear
		// down and reconnect the stream constantly.
	}, [baseUrl, streamName, reloadKey]);

	useEffect(() => {
		if (playerRef.current?.video) {
			playerRef.current.video.style.objectFit = fitMode;
		}
	}, [fitMode]);

	return <div ref={containerRef} className="h-full w-full" />;
}
