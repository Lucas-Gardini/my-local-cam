import { VideoRTC } from "./video-rtc.js";

export const CLEAN_VIDEO_STREAM_TAG = "clean-video-stream";

/**
 * go2rtc's own stream.html hardcodes native <video controls>, which is wrong
 * for a security-camera grid (no play/pause/volume chrome wanted). This
 * subclass just strips that instead of building a WebRTC/MSE client from
 * scratch — VideoRTC still owns all the actual stream negotiation.
 */
class CleanVideoStream extends VideoRTC {
	oninit(): void {
		super.oninit();
		this.video.controls = false;
		this.video.muted = true;
		this.video.style.objectFit = "cover";
		this.video.style.background = "black";
	}
}

if (!customElements.get(CLEAN_VIDEO_STREAM_TAG)) {
	customElements.define(CLEAN_VIDEO_STREAM_TAG, CleanVideoStream);
}
