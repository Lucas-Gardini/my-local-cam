export interface Leaving {
	/** The stream it plays. */
	name: string;
	close(): void;
}

/**
 * A video whose place on screen is going away waits here for the place that opens in the same
 * change, as when a camera of the grid is expanded. Nobody took it: it closes at once.
 */
export function createHandover<T extends Leaving>() {
	const waiting = new Map<T, string>();
	return {
		leave(key: string, video: T) {
			waiting.set(video, key);
			queueMicrotask(() => {
				if (waiting.delete(video)) video.close();
			});
		},
		/** Prefers the same stream. Another one of the same camera serves while the new one connects. */
		take(key: string, name: string): T | undefined {
			const found = [...waiting].filter(([, other]) => other === key).map(([video]) => video);
			const video = found.find((item) => item.name === name) ?? found[0];
			if (video) waiting.delete(video);
			return video;
		},
	};
}
