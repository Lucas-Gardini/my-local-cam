import { randomBytes } from "node:crypto";
import net from "node:net";
import { packet, PacketReader, sofiaHash } from "./dvr";
import type { Playback } from "./playback";

const USER = "gravacao";
const LOGIN = 1000;
const CLAIM = 1413;
const START = 1410;
const DATA = 1412;
/** An information frame, which go2rtc ignores. Without data it closes the connection after five seconds. */
const NOTHING = Buffer.from([0, 0, 1, 0xf9, 0, 0, 0, 0]);
const QUIET = 1000;

export interface Relay {
	/** For go2rtc. The key inside is random, and works only for this playback. */
	source: string;
	close(): void;
}

/**
 * go2rtc speaks DVR-IP but not its recordings. This pretends to be a camera of the same kind, only on
 * this computer, that shows what the DVR recorded.
 */
export async function startRelay(playback: Playback): Promise<Relay> {
	const key = randomBytes(24).toString("hex");
	const sockets = new Set<net.Socket>();
	const server = net.createServer((socket) => {
		sockets.add(socket);
		const reader = new PacketReader();
		let known = false;
		let sent = 0;
		let quiet: NodeJS.Timeout | undefined;
		let detach = () => {};
		const send = (id: number, payload: Buffer) => {
			sent = Date.now();
			socket.write(packet(1, 0, id, payload));
		};
		const reply = (id: number, body: object) => send(id, Buffer.from(`${JSON.stringify(body)}\n\0`));
		socket.on("error", () => {});
		socket.on("close", () => {
			sockets.delete(socket);
			clearInterval(quiet);
			detach();
		});
		socket.on("data", (chunk) => {
			try {
				for (const { id, payload } of reader.feed(chunk)) {
					if (id === LOGIN) {
						const { UserName, PassWord } = JSON.parse(payload.toString().replace(/[\n\0]+$/, ""));
						known = UserName === USER && PassWord === sofiaHash(key);
						if (!known) throw new Error();
						reply(LOGIN + 1, { Ret: 100, SessionID: "0x00000001", AliveInterval: 20 });
					} else if (!known) throw new Error();
					else if (id === CLAIM) reply(CLAIM + 1, { Name: "OPMonitor", Ret: 100, SessionID: "0x00000001" });
					else if (id === START && !quiet) {
						quiet = setInterval(() => {
							if (Date.now() - sent >= QUIET) send(DATA, NOTHING);
						}, QUIET / 2);
						detach = playback.attach((data) => send(DATA, data));
					}
				}
			} catch {
				socket.destroy();
			}
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen({ host: "127.0.0.1", port: 0 }, resolve);
	});
	const { port } = server.address() as net.AddressInfo;
	return {
		source: `dvrip://${USER}:${key}@127.0.0.1:${port}?channel=0&subtype=0`,
		close() {
			for (const socket of sockets) socket.destroy();
			server.close();
		},
	};
}
