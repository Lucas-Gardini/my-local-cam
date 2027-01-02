/** `busy`: the other side still holds the last connection. `no-ssh`: the program is missing in the server. */
export type OutsideFailure = "unreachable" | "identity" | "refused" | "busy" | "no-ssh";

/** The way in from the internet, through a server of the user. */
export interface OutsideState {
	/** Null before linking. */
	link: { name: string } | null;
	enabled: boolean;
	status: "off" | "connecting" | "connected";
	/** Why the last attempt failed, while it goes on trying. */
	failure: OutsideFailure | null;
	/** The port for video straight through the network of the house, when it is open. */
	direct: number | null;
	/** Of the package in the VPS. Null: older than 0.53, which does not say. Absent: not known. */
	version?: string | null;
	devices: OutsideDevice[];
	/** The code waiting for a phone. */
	pairing: { code: string; expiresAt: number } | null;
}

/** What a phone may do besides watching live. Absent is no when the code is created, and "as it is" in a change. */
export interface OutsidePermissions {
	recordings?: boolean;
	/** Move the cameras and speak through them. */
	control?: boolean;
}
export interface OutsideDevice extends Required<OutsidePermissions> {
	id: string;
	name: string;
	cameraIds: string[];
	lastSeen: number;
	lastAddress: string | null;
	watching: boolean;
}
