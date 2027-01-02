export const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const numbers = (version: string) => version.split(".").map(Number);

export function isNewer(candidate: string, current: string): boolean {
	const [a, b] = [numbers(candidate), numbers(current)];
	for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
	return false;
}

/** The first version of the packages that updates itself. */
const SELF = "0.53.0";
const DOWNLOADS = "https://github.com/Lucas-Gardini/my-local-cam/releases/download";

/** What the user types in the other machine. `installed` is null when it is too old to say. */
const command = (program: string, get: string, file: (version: string) => string) => (installed: string | null, target: string) =>
	installed && !isNewer(SELF, installed)
		? `sudo ${program} upgrade`
		: `${get} ${DOWNLOADS}/v${target}/${file(target)} && sudo apt install ./${file(target)}`;

// Each one uses what its machine already has: curl is not part of Debian, and the package of the VPS asks for it.
export const serverCommand = command("mylocalcam-server", "wget", (version) => `MyLocalCam-Server-${version}-amd64.deb`);
export const bridgeCommand = command("mylocalcam-bridge", "curl -fLO", (version) => `MyLocalCam-Bridge-${version}-all.deb`);
