interface Dependencies {
	isLocked(): boolean;
	hasPassword(): boolean;
	/** The user chose to lock together with Windows or Linux. */
	withSystem(): boolean;
	lock(): void;
	/** Ends every video and forgets the camera addresses. Runs already locked. */
	conceal(): void;
}

export function createSessionLock({ isLocked, hasPassword, withSystem, lock, conceal }: Dependencies) {
	function lockNow() {
		// Without a password nobody could open it again.
		if (isLocked() || !hasPassword()) return;
		lock();
		conceal();
	}
	return {
		lockNow,
		systemLocked() {
			if (withSystem()) lockNow();
		},
	};
}
