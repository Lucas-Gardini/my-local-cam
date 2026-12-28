import { createCaptureShield } from "./captureShield";
import { applicationStore } from "./storage/applicationStore";

/** Electron has no way to ask this on Linux. */
export const captureShield = createCaptureShield(
	() => applicationStore.getSettings().hideFromCapture,
	process.platform !== "linux",
);
