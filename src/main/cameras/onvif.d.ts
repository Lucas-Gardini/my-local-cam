declare module "onvif" {
	export interface OnvifResolution {
		width?: number;
		height?: number;
	}

	export interface OnvifVideoEncoderConfiguration {
		resolution?: OnvifResolution;
	}

	export interface OnvifProfile {
		PTZConfiguration?: {
			defaultContinuousPanTiltVelocitySpace?: string;
			defaultContinuousZoomVelocitySpace?: string;
			nodeToken?: string | number;
		};
		$: { token: string; fixed?: boolean };
		name?: string;
		/** Numeric tokens arrive as numbers. */
		videoSourceConfiguration?: { sourceToken?: string | number };
		videoEncoderConfiguration?: OnvifVideoEncoderConfiguration;
	}

	export interface StreamUriResponse {
		uri: string;
	}

	export interface CamOptions {
		useSecure?: boolean;
		preserveAddress?: boolean;
		hostname: string;
		port?: number;
		path?: string;
		username?: string;
		password?: string;
		timeout?: number;
		autoconnect?: boolean;
	}

	export interface GetStreamUriOptions {
		protocol?: "RTSP" | "RtspUnicast" | "RtspMulticast" | "RtspOverHttp" | "HTTP" | "UDP";
		profileToken?: string;
	}

	export class Cam {
		continuousMove(
			options: {
				profileToken: string;
				timeout: number;
				x: number;
				y: number;
				zoom: number;
				onlySendPanTilt: boolean;
				onlySendZoom: boolean;
			},
			callback: (error?: Error) => void,
		): void;
		stop(
			options: { profileToken: string; panTilt: boolean; zoom: boolean },
			callback: (error?: Error) => void,
		): void;
		/** The second object goes from token to preset. Names that look like numbers arrive as numbers. */
		getPresets(
			options: { profileToken: string },
			callback: (error: Error | null, byName: unknown, byToken: Record<string, { name?: unknown }>) => void,
		): void;
		/** These put the text in the XML as it is: escape it before. */
		gotoPreset(options: { profileToken: string; preset: string }, callback: (error?: Error | null) => void): void;
		setPreset(
			options: { profileToken: string; presetName: string; presetToken?: string },
			callback: (error?: Error | null) => void,
		): void;
		gotoHomePosition(options: { profileToken: string }, callback: (error?: Error | null) => void): void;
		getNodes(
			callback: (error: Error | null, nodes?: Record<string, { homeSupported?: unknown }>) => void,
		): void;
		constructor(options: CamOptions, callback: (this: Cam, err: Error | null) => void);
		/** Absent when the camera listed no media service. */
		profiles?: OnvifProfile[];
		/** Clock of the camera, less the time this process has been running. In milliseconds. */
		timeShift?: number;
		/** Fills the addresses of the services. */
		getCapabilities(callback: (error: Error | null) => void): void;
		/** Fills `profiles`. */
		getProfiles(callback: (error: Error | null) => void): void;
		connect(callback: (this: Cam, err: Error | null) => void): void;
		getStreamUri(
			options: GetStreamUriOptions,
			callback: (this: Cam, err: Error | null, stream: StreamUriResponse | null) => void,
		): void;
	}
}
