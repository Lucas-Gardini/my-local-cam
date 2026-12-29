const PREFIX = "mylocalcam-";
const SUFFIX = ".local";
const LONGEST = 40;

/** The whole name other devices open. Only the middle is the user's. */
export const REMOTE_NAME = /^mylocalcam-[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.local$/;

export const remoteHost = (name: string) => PREFIX + name + SUFFIX;
export const remoteNameOf = (host: string) => host.slice(PREFIX.length, -SUFFIX.length);

/** "Casa do João" becomes "casa-do-joao". Empty when nothing usable was typed. */
export function cleanRemoteName(typed: string): string {
	return typed
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-/, "")
		.slice(0, LONGEST)
		.replace(/-$/, "");
}
