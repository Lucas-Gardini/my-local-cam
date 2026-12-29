export interface RemoteDevice {
	id: string;
	name: string;
	lastSeen: number;
	watching: boolean;
	/** Null sees every shared camera, including the ones shared later. */
	cameraIds: string[] | null;
}

/** When the computer stays on for the devices watching. The screen may still turn off. */
export type RemoteKeepAwake = "plugged" | "always" | "never";

export interface RemoteState {
	enabled: boolean;
	keepAwake: RemoteKeepAwake;
	/** null while the server is off or could not start. */
	port: number | null;
	error: boolean;
	hostname: string | null;
	addresses: { name: string; address: string }[];
	cameraIds: string[];
	devices: RemoteDevice[];
	pairing: { code: string; expiresAt: number } | null;
}
