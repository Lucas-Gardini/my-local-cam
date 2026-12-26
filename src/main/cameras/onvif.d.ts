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
		constructor(options: CamOptions, callback: (this: Cam, err: Error | null) => void);
		profiles: OnvifProfile[];
		connect(callback: (this: Cam, err: Error | null) => void): void;
		getStreamUri(
			options: GetStreamUriOptions,
			callback: (this: Cam, err: Error | null, stream: StreamUriResponse | null) => void,
		): void;
	}
}
