import type { FailureReason } from "@shared/streamFailure";
import { watchNegotiation } from "./streamFailure";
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
			this.lose();
		}
		return false;
	}
	private lose(reason?: FailureReason) {
		this.dispatchEvent(new CustomEvent("streamlost", { detail: reason }));
	}
	onopen(): string[] {
		if (!this.isConnected || !this.ws) return [];
		const modes = super.onopen();
		// First in line: losing the stream closes the socket before the client asks for JPEG
		// images, which would try a refused password once more.
		this.onmessage = {
			failure: watchNegotiation((reason) => this.lose(reason)),
			...this.onmessage,
		};
		return modes;
	}
	/**
	 * Going from MSE to WebRTC empties the video for a moment. An image stays over it until the next
	 * one. It comes from the new video, which always has one: the old may have run out of data.
	 */
	onpcvideo(next: HTMLVideoElement) {
		const { video } = this;
		const still = document.createElement("canvas");
		still.width = next.videoWidth;
		still.height = next.videoHeight;
		still.style.cssText = `position:absolute;inset:0;width:100%;height:100%;object-fit:${video.style.objectFit}`;
		if (next.videoWidth) still.getContext("2d")?.drawImage(next, 0, 0);
		super.onpcvideo(next);
		if (!still.width || !(video.srcObject instanceof MediaStream)) return;
		this.appendChild(still);
		const remove = () => still.remove();
		video.requestVideoFrameCallback(remove);
		// A stream that stopped right then must not look alive.
		setTimeout(remove, 2000);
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
