import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import { isTurned, videoTransform } from "@shared/orientation";
import type { CameraQuality } from "@shared/settings.types";
import { useLayoutEffect, useRef } from "react";
import { handover, type LiveVideo, openVideo } from "../lib/liveVideo";
import { outageFor } from "../lib/outage";
import { createPasswordGuard } from "../lib/passwordGuard";
import { type PlayerState, startPlayer } from "../lib/player";

/** For go2rtc to close the previous connection to the device. */
const RELEASE = 500;

interface CameraPlayerProps {
	camera: CameraViewModel;
	baseUrl: string;
	quality: CameraQuality;
	fitMode: CameraFitMode;
	covered: boolean;
	/** A new value drops the connection and opens another. */
	reload?: number;
	onState: (state: PlayerState) => void;
	onMedia: (video: HTMLVideoElement | null) => void;
	onAudio: (enabled: boolean) => void;
	onMuted: (muted: boolean) => void;
}

export function CameraPlayer({
	camera,
	baseUrl,
	quality,
	fitMode,
	covered,
	reload = 0,
	onState,
	onMedia,
	onAudio,
	onMuted,
}: CameraPlayerProps) {
	const { id: cameraId, lowStreamName, highStreamName } = camera;
	const streamName = quality === "high" ? highStreamName : lowStreamName;
	// SD and HD share the password.
	const streams = `${lowStreamName} ${highStreamName}`;
	const containerRef = useRef<HTMLDivElement>(null);
	const visibility = useRef<(covered: boolean) => void>();
	const fit = useRef(fitMode);
	const latestReload = useRef(reload);
	latestReload.current = reload;
	const media = useRef<HTMLVideoElement | null>(null);
	useLayoutEffect(() => {
		fit.current = fitMode;
		if (media.current) media.current.style.objectFit = fitMode;
	}, [fitMode]);
	useLayoutEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		/** The place is going away, but the video may go on in another one. */
		let leaving = false;
		const url = `${baseUrl}/api/ws?src=${encodeURIComponent(streamName)}`;
		const place = `${cameraId} ${streams}`;
		const player = startPlayer((events) => {
			let retry: ReturnType<typeof setTimeout> | undefined;
			let cover = handover.take(place, streamName);
			let current: LiveVideo | undefined;
			function uncover() {
				cover?.close();
				cover = undefined;
			}
			function show(video: LiveVideo) {
				current = video;
				video.show(container as HTMLDivElement, fit.current, {
					frame(resolution) {
						uncover();
						events.frame(resolution);
					},
					lost(reason) {
						if (!cover || reason === "authentication") return events.lost(reason);
						// Some DVRs accept only one connection: let go of the other video and try once more.
						uncover();
						video.close();
						current = undefined;
						retry = setTimeout(() => show(openVideo(cameraId, streamName, url)), RELEASE);
					},
					media(element) {
						media.current = element;
						element.style.objectFit = fit.current;
						onMedia(element);
					},
					audio: onAudio,
					muted: onMuted,
				});
			}
			if (cover?.name === streamName) {
				const same = cover;
				cover = undefined;
				show(same);
			} else {
				cover?.show(
					container,
					fit.current,
					{ frame() {}, lost: uncover, media() {}, audio() {}, muted() {} },
					true,
				);
				show(openVideo(cameraId, streamName, url));
			}
			return () => {
				clearTimeout(retry);
				const kept = leaving ? (current?.picture ? current : cover) : undefined;
				for (const video of [current, cover]) if (video !== kept) video?.close();
				if (kept) {
					kept.release();
					handover.leave(place, kept);
				}
				media.current = null;
				onMedia(null);
				onAudio(false);
				onMuted(true);
			};
		}, onState, outageFor(cameraId), createPasswordGuard(cameraId, streams));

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
			// Reloading by hand asks for a new connection.
			leaving = latestReload.current === reload;
			player.dispose();
		};
	}, [cameraId, baseUrl, streamName, streams, reload, onState, onMedia, onAudio, onMuted]);
	useLayoutEffect(() => visibility.current?.(covered));
	const transform = videoTransform(camera.orientation);
	const [width, height] = isTurned(camera.orientation) ? ["100cqh", "100cqw"] : ["100%", "100%"];
	return (
		<div className="relative h-full w-full overflow-hidden [container-type:size]">
			{/* On its side, the video takes the height of the area as its width. */}
			<div
				ref={containerRef}
				style={
					transform
						? { position: "absolute", left: "50%", top: "50%", width, height, transform: `translate(-50%, -50%) ${transform}` }
						: { width, height }
				}
			/>
		</div>
	);
}
