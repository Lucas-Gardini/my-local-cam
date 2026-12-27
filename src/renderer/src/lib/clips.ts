import type { CameraQuality } from "@shared/settings.types";
import { useCallback, useEffect, useRef, useState } from "react";
import { announcePhotos } from "./photos";

/** Only the window that started the clip tells how it ended. */
let own = false;

async function announceEnd() {
	if (!own) return;
	const { current, last } = await window.myLocalCam.clips.state();
	if (!own || current || !last) return;
	own = false;
	announcePhotos({ saved: last.saved ? 1 : 0, failed: last.saved ? 0 : 1, text: last.message });
}
const onClip = (listener: () => void) =>
	window.myLocalCam.session.onChange((kind) => {
		if (kind === "clip") listener();
	});
export const watchClips = () => onClip(() => void announceEnd().catch(() => {}));

async function startClip(cameraId: string, quality: CameraQuality): Promise<void> {
	const { clips, photos } = window.myLocalCam;
	let result = await clips.start(cameraId, quality);
	if (result.state === "no-folder") {
		if (!(await photos.chooseFolder())) return;
		result = await clips.start(cameraId, quality);
	}
	if (result.state === "failed") throw new Error(result.message);
	own = true;
	await announceEnd();
}

/** The clip belongs to the camera on screen: leaving it ends the recording. */
export function useClip(cameraId: string, quality: CameraQuality, enabled: boolean) {
	const [seconds, setSeconds] = useState<number | null>(null);
	const [busy, setBusy] = useState(false);
	const recording = seconds !== null;
	const active = useRef(false);
	useEffect(() => {
		if (!enabled) return;
		let gone = false;
		const read = () =>
			void window.myLocalCam.clips
				.state()
				.then(({ current }) => {
					if (gone) return;
					active.current = current?.cameraId === cameraId;
					setSeconds(active.current && current ? current.seconds : null);
				})
				.catch(() => {});
		const off = onClip(read);
		const timer = recording ? window.setInterval(read, 500) : undefined;
		return () => {
			gone = true;
			off();
			window.clearInterval(timer);
		};
	}, [cameraId, enabled, recording]);
	useEffect(
		() => () => {
			if (active.current) void window.myLocalCam.clips.stop().catch(() => {});
		},
		[],
	);
	const toggle = useCallback(async () => {
		setBusy(true);
		try {
			if (active.current) await window.myLocalCam.clips.stop();
			else await startClip(cameraId, quality);
		} catch (error) {
			announcePhotos({ saved: 0, failed: 1, text: (error as Error).message });
		} finally {
			setBusy(false);
		}
	}, [cameraId, quality]);
	return { seconds, busy, toggle };
}
