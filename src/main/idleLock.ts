interface IdleState {
	idleMinutes?: number;
	hasPassword: boolean;
	idleSeconds: number;
	/** Someone is seeing a camera without touching the computer. */
	watching: boolean;
}

export function shouldLockIdle({ idleMinutes, hasPassword, idleSeconds, watching }: IdleState): boolean {
	return !!idleMinutes && hasPassword && !watching && idleSeconds >= idleMinutes * 60;
}
