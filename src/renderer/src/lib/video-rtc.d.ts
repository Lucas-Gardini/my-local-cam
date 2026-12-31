export declare class VideoRTC extends HTMLElement {
	mode: string;
	media: string;
	background: boolean;
	visibilityThreshold: number;
	visibilityCheck: boolean;
	video: HTMLVideoElement;
	set src(value: string);
	play(): void;
	oninit(): void;
	onconnect(): boolean;
	onclose(): boolean;
	onopen(): string[];
	ondisconnect(): void;
	onmjpeg(): void;
	onpcvideo(video: HTMLVideoElement): void;
	ondata: (data: ArrayBuffer) => void;
	onmessage: Record<string, (message: { type: string; value: string }) => void>;
	pcConfig: RTCConfiguration;
	wsState: number;
	ws: WebSocket | null;
	pc: RTCPeerConnection | null;
	mseCodecs: string;
}
