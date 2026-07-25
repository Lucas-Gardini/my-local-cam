interface CameraPlayerProps {
	baseUrl: string;
	streamName: string;
	reloadKey: number;
	onLoad?: () => void;
}

export function CameraPlayer({ baseUrl, streamName, reloadKey, onLoad }: CameraPlayerProps) {
	const src = `${baseUrl}/stream.html?src=${encodeURIComponent(streamName)}&mode=webrtc`;

	return (
		<iframe
			key={reloadKey}
			src={src}
			title={streamName}
			allow="autoplay; fullscreen"
			className="h-full w-full border-0"
			onLoad={onLoad}
		/>
	);
}
