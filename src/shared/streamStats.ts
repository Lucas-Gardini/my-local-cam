export interface StreamStats {
	mode: "WebRTC" | "MSE" | "JPEG";
	/** As `H.264`. */
	codec: string | null;
	/** Null until there are two readings to compare. */
	fps: number | null;
	mbps: number | null;
	/** Frames thrown away since the video opened. */
	dropped: number | null;
	/** Decoded by the graphics card. Null when the system does not say. */
	hardware: boolean | null;
}
