export interface RemoteDevice {
	id: string;
	name: string;
	lastSeen: number;
	watching: boolean;
}

export interface RemoteState {
	enabled: boolean;
	/** null while the server is off or could not start. */
	port: number | null;
	error: boolean;
	addresses: { name: string; address: string }[];
	cameraIds: string[];
	devices: RemoteDevice[];
	pairing: { code: string; expiresAt: number } | null;
}
