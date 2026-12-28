/** For screen readers. The attempts in between a fall and the return say nothing. */
export function createStatusAnnouncer() {
	const down = new Set<string>();
	/** A camera that is not there has no open video. */
	return (cameras: { id: string; name: string; status: string }[]): string => {
		const open = new Set(cameras.map(({ id }) => id));
		for (const id of down) if (!open.has(id)) down.delete(id);
		const fell: string[] = [];
		const back: string[] = [];
		for (const { id, name, status } of cameras) {
			if ((status === "offline" || status === "stalled") && !down.has(id)) {
				down.add(id);
				fell.push(name);
			} else if (status === "online" && down.delete(id)) back.push(name);
		}
		return [fell.length && `${fell.join(", ")}: sem sinal.`, back.length && `${back.join(", ")}: ao vivo de novo.`]
			.filter(Boolean)
			.join(" ");
	};
}
