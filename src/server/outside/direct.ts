import { createDataVideo } from "./dataVideo";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { isPrivateAddress } from "../../main/remote/address";
import type { Direct } from "../../main/remote/server";

const MAX_OFFER = 64 * 1024;
/** The first message only says who it is for. */
const MAX_FIRST = 1024;
/** Connections that have not said who they are for yet. */
const MAX_WAITING = 100;
/** A phone may try through more than one of its networks. */
const MAX_PER_SESSION = 4;
const COOKIE = 0x2112a442;
const USERNAME = 6;

/** The name in the first STUN request: the one of this side, a colon and the one of the phone. */
export function readUser(packet: Buffer): string | null {
	if (packet.length < 20 || packet.readUInt16BE(0) !== 1 || packet.readUInt32BE(4) !== COOKIE || packet.readUInt16BE(2) !== packet.length - 20) return null;
	for (let at = 20; at + 4 <= packet.length; ) {
		const size = packet.readUInt16BE(at + 2);
		if (at + 4 + size > packet.length) return null;
		if (packet.readUInt16BE(at) === USERNAME) return packet.toString("utf8", at + 4, at + 4 + size);
		at += 4 + Math.ceil(size / 4) * 4;
	}
	return null;
}

/** What go2rtc needs to know of the phone. Whatever is not here, known or not, does not reach it. */
const KEPT = /^([vostbcm]=|a=(group|msid-semantic|extmap-allow-mixed|extmap|mid|ice-ufrag|ice-pwd|ice-options|fingerprint|setup|recvonly|rtcp-mux|rtcp-rsize|rtcp-fb|rtpmap|fmtp)(:|$))/;

/**
 * The offer that go2rtc receives, written again line by line. It never has an address: the phone is the one that calls.
 * Null for who wants more than to receive picture and sound.
 */
export function cleanOffer(sdp: string): string | null {
	if (sdp.length > MAX_OFFER) return null;
	// go2rtc also ends a line at a lone \r.
	const lines = sdp.split(/[\r\n]+/).filter(Boolean);
	if (lines[0] !== "v=0" || lines.some((line) => !/^[\x20-\x7e]+$/.test(line))) return null;
	const starts = lines.flatMap((line, index) => (line.startsWith("m=") ? [index] : []));
	const medias = starts.map((start, index) => lines.slice(start, starts[index + 1]));
	const receives = (media: string[]) => /^m=(video|audio) /.test(media[0]) && media.includes("a=recvonly") && !media.some((line) => /^a=(sendrecv|sendonly)/i.test(line));
	if (!medias.length || !medias.every(receives)) return null;
	const kept = lines.filter((line) => KEPT.test(line)).map((line) => line.replace(/^(o=.* |c=)IN IP[46] .*$/, "$1IN IP4 0.0.0.0"));
	return `${kept.join("\r\n")}\r\n`;
}

interface Dependencies {
	host?: string;
	/** Of go2rtc, in this computer. */
	webrtcPort: number;
	address(): Promise<string | undefined>;
	allowed?(address: string | undefined): boolean;
	/** How long a connection may take to say who it is for. */
	patience?: number;
}
/** The port for video inside the house. Nothing passes before a phone is authorized, through the other way. */
export function createDirect({ host, webrtcPort, address, allowed = isPrivateAddress, patience = 5000 }: Dependencies) {
	const data = createDataVideo(address, host);
	const sessions = new Map<string, Set<Socket>>();
	const waiting = new Set<Socket>();

	function join(socket: Socket, user: string, first: Buffer): void {
		const session = sessions.get(user);
		if (!session || session.size >= MAX_PER_SESSION) return void socket.destroy();
		const media = connect(webrtcPort, "127.0.0.1");
		session.add(socket);
		const end = () => {
			session.delete(socket);
			socket.destroy();
			media.destroy();
		};
		socket.on("error", end).on("close", end);
		media.on("error", end).on("close", end);
		socket.setNoDelay(true);
		media.setNoDelay(true);
		media.write(first);
		socket.pipe(media).pipe(socket);
	}
	const server = createServer((socket): void => {
		socket.on("error", () => socket.destroy());
		if (!allowed(socket.remoteAddress)) return void socket.destroy();
		// Who came first and said nothing makes room.
		if (waiting.size >= MAX_WAITING) [...waiting][0].destroy();
		waiting.add(socket);
		const timer = setTimeout(() => socket.destroy(), patience);
		const done = () => {
			clearTimeout(timer);
			waiting.delete(socket);
		};
		socket.on("close", done);
		let first = Buffer.alloc(0);
		socket.on("data", function read(data: Buffer): void {
			first = Buffer.concat([first, data]);
			if (first.length < 2) return;
			const size = first.readUInt16BE(0);
			if (size > MAX_FIRST) return void socket.destroy();
			if (first.length < 2 + size) return;
			socket.off("data", read);
			socket.pause();
			done();
			join(socket, readUser(first.subarray(2, 2 + size))?.split(":")[0] ?? "", first);
		});
	});
	server.on("error", () => {}); // listen() reports its own failures
	const port = () => (server.listening ? (server.address() as AddressInfo).port : null);

	return {
		async listen(wanted: number, host = "0.0.0.0"): Promise<number> {
			await new Promise<void>((resolve, reject) => {
				server.once("error", reject);
				server.listen(wanted, host, () => {
					server.off("error", reject);
					resolve();
				});
			});
			return port() as number;
		},
		/** Null while closed. */
		port,
		data,
		ready: () => server.listening,
		cleanOffer,
		async admit(answer: string) {
			const user = /^a=ice-ufrag:(\S+)/m.exec(answer)?.[1];
			const home = await address();
			if (!user || !home || !server.listening) return null;
			const session = new Set<Socket>();
			sessions.set(user, session);
			// go2rtc only knows its own addresses, which are worth nothing to the phone.
			const lines = answer.split(/\r?\n/).filter((line) => line && !/^a=(candidate|end-of-candidates)/.test(line));
			// Picture and sound share the connection of the first of them, and an address in the other is ignored.
			const second = lines.findIndex((line, index) => line.startsWith("m=") && lines.slice(0, index).some((before) => before.startsWith("m=")));
			lines.splice(second < 0 ? lines.length : second, 0, `a=candidate:1 1 tcp 1518280447 ${home} ${port()} typ host tcptype passive`, "a=end-of-candidates");
			const text = `${lines.join("\r\n")}\r\n`;
			return {
				answer: text.replace(/^(o=.* IN IP4 )\S+/m, "$10.0.0.0"),
				end() {
					sessions.delete(user);
					for (const socket of [...session]) socket.destroy();
				},
			};
		},
		async close() {
			data.close();
			if (!server.listening) return;
			const closed = new Promise<void>((resolve) => server.close(() => resolve()));
			for (const socket of [...waiting, ...[...sessions.values()].flatMap((session) => [...session])]) socket.destroy();
			sessions.clear();
			await closed;
		},
	} satisfies Direct & Record<string, unknown>;
}
