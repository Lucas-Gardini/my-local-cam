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
}
