import type { DownloadState } from "@shared/savedRecordings";
import { useEffect, useState } from "react";
import { announcePhotos } from "./photos";

/** Only the window that asked tells how it ended. */
let own = false;

const onDownload = (listener: () => void) =>
	window.myLocalCam.session.onChange((kind) => {
		if (kind === "download") listener();
	});
async function announceEnd() {
	if (!own) return;
	const { current, last } = await window.myLocalCam.saved.downloadState();
	if (!own || current || !last) return;
	own = false;
	announcePhotos({ saved: last.saved ? 1 : 0, failed: last.saved ? 0 : 1, text: last.message });
}
/** The screen of the recordings may already be closed when it ends. */
export const watchDownloads = () => onDownload(() => void announceEnd().catch(() => {}));

export async function startDownload(cameraId: string, day: string, from: number, to: number): Promise<void> {
	const { saved, photos } = window.myLocalCam;
	let result = await saved.download(cameraId, day, from, to);
	if (result.state === "no-folder") {
		if (!(await photos.chooseFolder())) return;
		result = await saved.download(cameraId, day, from, to);
	}
	if (result.state === "failed") throw new Error(result.message);
	own = true;
	await announceEnd();
}

/** What is being copied now, of any camera. */
export function useDownload(): DownloadState["current"] {
	const [current, setCurrent] = useState<DownloadState["current"]>(null);
	useEffect(() => {
		let gone = false;
		const read = () =>
			void window.myLocalCam.saved
				.downloadState()
				.then((state) => !gone && setCurrent(state.current))
				.catch(() => {});
		const off = onDownload(read);
		read();
		return () => {
			gone = true;
			off();
		};
	}, []);
	return current;
}
