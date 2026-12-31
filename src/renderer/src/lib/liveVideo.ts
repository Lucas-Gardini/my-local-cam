import type { CameraFitMode } from "@shared/camera.types";
import type { FailureReason } from "@shared/streamFailure";
import { CLEAN_VIDEO_STREAM_TAG, type CleanVideoStream } from "./cleanVideoStream";
import { createHandover } from "./handover";
import { releaseAudio } from "./player";
import { trackStream } from "./streamStats";

export interface VideoOwner {
	frame(resolution: string | null): void;
	lost(reason?: FailureReason): void;
	/** Once, when there is a picture to photograph. */
	media(video: HTMLVideoElement): void;
	audio(available: boolean): void;
	muted(muted: boolean): void;
}
export type LiveVideo = ReturnType<typeof openVideo>;
export const handover = createHandover<LiveVideo>();

/** One connection to go2rtc and its picture. It can change places without connecting again. */
export function openVideo(cameraId: string, name: string, url: string) {
	const element = document.createElement(CLEAN_VIDEO_STREAM_TAG) as CleanVideoStream;
	const listeners = new AbortController();
	const options = { signal: listeners.signal };
	let owner: VideoOwner | null = null;
	let untrack = () => {};
	let picture = false;
	let sized = false;
	let hasAudio = false;
	let callback = 0;

	const resolution = () => `${element.video.videoWidth}×${element.video.videoHeight}`;
	function frame() {
		if (!element.isConnected) return;
		const { video } = element;
		const stream = video.srcObject;
		const decoded =
			(video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount ?? 0;
		const audio =
			stream instanceof MediaStream
				? stream.getAudioTracks().some((track) => track.readyState === "live" && !track.muted)
				: /mp4a|flac|opus/i.test(element.mseCodecs) || decoded > 0;
		if (audio !== hasAudio) {
			hasAudio = audio;
			owner?.audio(audio);
			if (!audio) releaseAudio(video);
		}
		if (video.videoWidth && video.videoHeight) {
			picture = true;
			if (!sized) {
				sized = true;
				owner?.media(video);
			}
			owner?.frame(resolution());
		}
		callback = video.requestVideoFrameCallback(frame);
	}
	function start() {
		const { video } = element;
		element.addEventListener(
			"streamlost",
			(event) => owner?.lost((event as CustomEvent<FailureReason | undefined>).detail),
			options,
		);
		element.addEventListener(
			"posterframe",
			() => {
				picture = true;
				owner?.frame(null);
			},
			options,
		);
		video.addEventListener("volumechange", () => owner?.muted(video.muted), options);
		// The computer announced H.265 but could not decode it.
		video.addEventListener(
			"error",
			() => owner?.lost(!sized && /hvc1|hev1/.test(element.mseCodecs) ? "unsupported-codec" : undefined),
			options,
		);
		callback = video.requestVideoFrameCallback(frame);
		element.src = url;
	}
	return {
		name,
		get video() {
			return element.video;
		},
		/** There was already an image. */
		get picture() {
			return picture;
		},
		/** `over` covers a video that is still connecting in the same place. */
		show(container: HTMLElement, fitMode: CameraFitMode, next: VideoOwner, over = false) {
			const first = !element.video;
			element.style.cssText = `width:100%;height:100%;display:block;position:${over ? "absolute" : "relative"};${over ? "inset:0;z-index:1" : ""}`;
			owner = next;
			if (element.parentElement !== container) container.appendChild(element);
			element.video.style.objectFit = fitMode;
			if (!over) untrack = trackStream(cameraId, element);
			if (first) return start();
			if (sized) next.media(element.video);
			next.audio(hasAudio);
			if (picture) next.frame(sized ? resolution() : null);
		},
		/** Its place is going away. The sound does not follow the picture. */
		release() {
			owner = null;
			untrack();
			releaseAudio(element.video);
		},
		close() {
			const { video } = element;
			owner = null;
			untrack();
			listeners.abort();
			video.cancelVideoFrameCallback(callback);
			releaseAudio(video);
			element.remove();
			if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
			element.ondisconnect();
			video.removeAttribute("src");
			video.load();
		},
	};
}

let warm: Promise<void> | undefined;
/**
 * The first WebRTC connection freezes the page for most of a second. This spends it on the opening
 * or the lock screen, which are still, and not on the first videos.
 */
export function warmUpVideo(): Promise<void> {
	warm ??= new Promise((resolve) => {
		// Gives the screen time to appear first.
		setTimeout(() => {
			try {
				new RTCPeerConnection().close();
			} catch {
				/* Without WebRTC the player uses MSE. */
			}
			resolve();
		}, 50);
	});
	return warm;
}
