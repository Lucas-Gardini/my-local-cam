import type { MyLocalCamApi } from "@shared/ipc.types";

declare global {
	interface Window {
		myLocalCam: MyLocalCamApi;
	}
}

export {};
