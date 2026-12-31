import type { CameraViewModel } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import { listCameras, toViewModel } from "./cameras/cameraRepository";
import { applicationStore } from "./storage/applicationStore";

interface Shown {
	cameras: CameraViewModel[];
	layouts: CameraLayout[];
}
let ofServer: Shown | null = null;
const listeners = new Set<() => void>();

/**
 * What the pages are showing, for the parts of the app that need the names: the floating camera, the
 * photos, the clips and the taskbar. It comes from this computer or from the recording server.
 */
export const catalog = {
	cameras: (): CameraViewModel[] => ofServer?.cameras ?? listCameras().map(toViewModel),
	layouts: (): CameraLayout[] => ofServer?.layouts ?? applicationStore.getLayouts(),
	/** Null goes back to this computer. */
	show(shown: Shown | null): void {
		ofServer = shown;
		for (const run of listeners) run();
	},
	onChange: (run: () => void) => void listeners.add(run),
};
