interface Dependencies {
	/** The computer may have slept past the idle limit. */
	lockIfIdle(): void;
	isLocked(): boolean;
	restartBridge(): Promise<void>;
	reconnect(): void;
}

/**
 * The computer is back from sleep. go2rtc still holds connections that died with the network, and a
 * new video could hang on one of them, so it starts over before the players reconnect.
 */
export function createResume({ lockIfIdle, isLocked, restartBridge, reconnect }: Dependencies) {
	let running = false;
	return async () => {
		if (running) return;
		running = true;
		try {
			lockIfIdle();
			if (isLocked()) return;
			// On failure go2rtc keeps trying by itself, and so do the players.
			await restartBridge().catch(() => {});
			if (!isLocked()) reconnect();
		} finally {
			running = false;
		}
	};
}
