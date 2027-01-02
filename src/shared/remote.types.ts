export interface RemoteDevice {
	id: string;
	name: string;
	lastSeen: number;
	watching: boolean;
	/** Null sees every shared camera, including the ones shared later. */
	cameraIds: string[] | null;
	/** Whether it may watch what the recording server kept. */
	recordings: boolean;
	/** Whether it may move the cameras. */
	control: boolean;
}

/** When the computer stays on for the devices watching. The screen may still turn off. */
export type RemoteKeepAwake = "plugged" | "always" | "never";

export interface RemoteState {
	enabled: boolean;
	keepAwake: RemoteKeepAwake;
	/** null while the server is off or could not start. */
	port: number | null;
	error: boolean;
	/** null while the name is not active in the network. */
	hostname: string | null;
	/** The part of it the user may change, also while it is not active. */
	name: string | null;
	addresses: { name: string; address: string }[];
	cameraIds: string[];
	devices: RemoteDevice[];
	pairing: { code: string; expiresAt: number } | null;
}
