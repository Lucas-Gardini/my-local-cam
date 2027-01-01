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
}
