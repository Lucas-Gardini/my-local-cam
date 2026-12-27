import type { CameraTestResult } from "@shared/camera.types";

interface ScanEvents<T> {
	onStart: (channel: T) => void;
	onResult: (channel: T, result: CameraTestResult) => void;
	stopped: () => boolean;
}

/** One channel at a time, and never again after a refused password: DVRs lock the user after a few of them. */
export async function scanChannels<T>(
	channels: T[],
	test: (channel: T) => Promise<CameraTestResult>,
	{ onStart, onResult, stopped }: ScanEvents<T>,
): Promise<"done" | "stopped" | "refused"> {
	for (const channel of channels) {
		if (stopped()) return "stopped";
		onStart(channel);
		const result = await test(channel);
		if (stopped()) return "stopped";
		onResult(channel, result);
		if (result.status === "authentication-error") return "refused";
	}
	return "done";
}
