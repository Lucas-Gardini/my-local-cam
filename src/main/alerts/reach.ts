import { connect } from "node:net";
import { TAPO_DEFAULT_PORT } from "@shared/tapo";

export interface Address {
	host: string;
	port: number;
}

const PORTS: Record<string, number> = { "rtsp:": 554, "rtsps:": 322, "dvrip:": 34567, "http:": 80, "https:": 443, "tapo:": TAPO_DEFAULT_PORT };
const TIMEOUT = 3000;

export function addressOf(source: string | null): Address | null {
	try {
		const { protocol, hostname, port } = new URL(source ?? "");
		const number = Number(port) || PORTS[protocol];
		return hostname && number ? { host: hostname.replace(/^\[|\]$/g, ""), port: number } : null;
	} catch {
		return null;
	}
}

/**
 * Whether the device accepts a connection. Nothing is sent, so there is no password to be refused
 * and no video to decode. A device that answers but has no picture goes unnoticed.
 */
export function answers({ host, port }: Address): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = connect({ host, port });
		const end = (ok: boolean) => {
			clearTimeout(timer);
			socket.destroy();
			resolve(ok);
		};
		const timer = setTimeout(() => end(false), TIMEOUT);
		socket.once("connect", () => end(true));
		socket.once("error", () => end(false));
	});
}
