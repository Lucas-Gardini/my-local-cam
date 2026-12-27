interface Entry {
	id: string;
	enabled: boolean;
}

/** Starts with the cameras in use now. A paused one is not on the screen, so its choice is kept. */
export function chosenCameras(input: string[] | undefined, current: string[] | null, cameras: Entry[]): string[] {
	if (!input) return current ?? cameras.filter((camera) => camera.enabled).map((camera) => camera.id);
	const paused = cameras.filter((camera) => !camera.enabled && current?.includes(camera.id));
	return [...new Set([...input, ...paused.map((camera) => camera.id)])];
}
