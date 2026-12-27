export function formatWait(ms: number): string {
	const total = Math.ceil(ms / 1000);
	const minutes = Math.floor(total / 60);
	const seconds = total % 60;
	return [minutes && `${minutes} min`, seconds && `${seconds} s`].filter(Boolean).join(" ");
}
