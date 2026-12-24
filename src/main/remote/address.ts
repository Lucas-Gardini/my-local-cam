import { createSocket } from "node:dgram";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";

/** Home network, link-local, this computer, or a personal VPN such as Tailscale (100.64.0.0/10). */
export function isPrivateAddress(address: string | undefined): boolean {
	const ip = address?.replace(/^::ffff:/i, "") ?? "";
	if (!isIPv4(ip)) return false;
	const [a, b] = ip.split(".").map(Number);
	return (
		a === 10 ||
		a === 127 ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 169 && b === 254) ||
		(a === 100 && b >= 64 && b <= 127)
	);
}

/** Address of the interface with the default route. Connecting a UDP socket sends nothing. */
function mainAddress(): Promise<string> {
	return new Promise((resolve) => {
		const socket = createSocket("udp4");
		const done = (address: string) => {
			socket.close();
			resolve(address);
		};
		socket.once("error", () => done(""));
		socket.connect(53, "192.0.2.1", () => done(socket.address().address));
	});
}

/** Addresses other devices can use, the most likely one first. */
export async function localAddresses(): Promise<{ name: string; address: string }[]> {
	const main = await mainAddress();
	return Object.entries(networkInterfaces())
		.flatMap(([name, list]) => (list ?? []).map((entry) => ({ name, ...entry })))
		.filter((e) => !e.internal && isPrivateAddress(e.address) && !e.address.startsWith("169.254."))
		.map(({ name, address }) => ({ name, address }))
		.sort((a, b) => Number(b.address === main) - Number(a.address === main));
}
