import { VideoRTC } from "./video-rtc.js";

export const CLEAN_VIDEO_STREAM_TAG = "clean-video-stream";

/**
 * go2rtc's own stream.html hardcodes native <video controls>, which is wrong
 * for a security-camera grid (no play/pause/volume chrome wanted). This
 * subclass just strips that instead of building a WebRTC/MSE client from
 * scratch — VideoRTC still owns all the actual stream negotiation.
 */
export class CleanVideoStream extends VideoRTC {
	oninit(): void {
		this.background = true;
		this.pcConfig.iceServers = [];
		super.oninit();
		this.video.controls = false;
		this.video.muted = true;
		this.video.style.background = "black";
	}
	// The controller recreates the full element so no callbacks cross sessions.
	onclose(): boolean {
		if (this.wsState !== WebSocket.CLOSED && this.isConnected) {
			this.dispatchEvent(new Event("streamlost"));
		}
		return false;
	}
	onopen(): string[] {
		return this.isConnected && this.ws ? super.onopen() : [];
	}
	onmjpeg() {
		super.onmjpeg();
		const render = this.ondata;
		this.ondata = (data) => {
			if (!this.isConnected) return;
			render(data);
			this.dispatchEvent(new Event("posterframe"));
		};
	}
}

if (!customElements.get(CLEAN_VIDEO_STREAM_TAG)) {
	customElements.define(CLEAN_VIDEO_STREAM_TAG, CleanVideoStream);
}
