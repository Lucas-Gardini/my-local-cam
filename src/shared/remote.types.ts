export interface RemoteDevice {
	id: string;
	name: string;
	lastSeen: number;
	watching: boolean;
}

/** When the computer stays on for the devices watching. The screen may still turn off. */
export type RemoteKeepAwake = "plugged" | "always" | "never";

export interface RemoteState {
	enabled: boolean;
	keepAwake: RemoteKeepAwake;
	/** null while the server is off or could not start. */
	port: number | null;
	error: boolean;
	addresses: { name: string; address: string }[];
	cameraIds: string[];
	devices: RemoteDevice[];
	pairing: { code: string; expiresAt: number } | null;
}
