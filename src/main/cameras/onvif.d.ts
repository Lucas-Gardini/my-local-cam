declare module "onvif" {
	export interface OnvifResolution {
		width?: number;
		height?: number;
	}

	export interface OnvifVideoEncoderConfiguration {
		resolution?: OnvifResolution;
	}

	export interface OnvifProfile {
		$: { token: string; fixed?: boolean };
		name?: string;
		videoEncoderConfiguration?: OnvifVideoEncoderConfiguration;
	}

	export interface StreamUriResponse {
		uri: string;
	}

	export interface CamOptions {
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
		constructor(options: CamOptions, callback: (this: Cam, err: Error | null) => void);
		profiles: OnvifProfile[];
		connect(callback: (this: Cam, err: Error | null) => void): void;
		getStreamUri(
			options: GetStreamUriOptions,
			callback: (this: Cam, err: Error | null, stream: StreamUriResponse | null) => void,
		): void;
	}
}
