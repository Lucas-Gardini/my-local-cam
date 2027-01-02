import { once } from "node:events";
import { type AddressInfo, connect, createServer, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanOffer, createDirect, readUser } from "../src/server/outside/direct";

/** The first message of a WebRTC connection by TCP: its size, and a STUN request that says who it is for. */
function stun(user: string, type = 1) {
	const name = Buffer.from(user);
	const padded = Buffer.alloc(Math.ceil(name.length / 4) * 4);
	name.copy(padded);
	const priority = Buffer.from([0, 0x24, 0, 4, 1, 2, 3, 4]);
	const attribute = Buffer.concat([Buffer.from([0, 6, 0, name.length]), padded]);
	const head = Buffer.alloc(20);
	head.writeUInt16BE(type, 0);
	head.writeUInt16BE(priority.length + attribute.length, 2);
	head.writeUInt32BE(0x2112a442, 4);
	const message = Buffer.concat([head, priority, attribute]);
	const size = Buffer.alloc(2);
	size.writeUInt16BE(message.length);
	return Buffer.concat([size, message]);
}
const answer = (user: string) =>
	["v=0", "o=- 1 1 IN IP4 127.0.0.1", "s=-", "t=0 0", "m=video 9 UDP/TLS/RTP/SAVPF 96", "c=IN IP4 0.0.0.0", `a=ice-ufrag:${user}`, "a=ice-pwd:x", "a=candidate:1 1 udp 1 127.0.0.1 8555 typ host", "a=candidate:2 1 tcp 1 10.9.9.9 8555 typ host tcptype passive", "a=end-of-candidates", "a=sendonly", ""].join("\r\n");

let media: Server;
let arrived: Socket[];
let heard: Buffer[];
let direct: ReturnType<typeof createDirect>;
let port: number;
let opened: Socket[];
let home: string | undefined;
let friendly: boolean;
beforeEach(async () => {
	arrived = [];
	heard = [];
	opened = [];
	home = "192.168.0.10";
	friendly = true;
	media = createServer((socket) => {
		arrived.push(socket);
		socket.on("error", () => {}).on("data", (data) => {
			heard.push(data);
			socket.write("video");
		});
	}).listen(0, "127.0.0.1");
	await once(media, "listening");
	direct = createDirect({ webrtcPort: (media.address() as AddressInfo).port, address: async () => home, allowed: () => friendly, patience: 300 });
	port = await direct.listen(0, "127.0.0.1");
});
afterEach(async () => {
	for (const socket of [...opened, ...arrived]) socket.destroy();
	await direct.close();
	media.close();
});
function call() {
	const socket = connect(port, "127.0.0.1").on("error", () => {});
	opened.push(socket);
	return socket;
}
const closed = (socket: Socket) => vi.waitFor(() => expect(socket.closed).toBe(true), 2000);

it("reads who the connection is for", () => {
	expect(readUser(stun("casa:celular").subarray(2))).toBe("casa:celular");
	expect(readUser(stun("casa:celular", 0x101).subarray(2))).toBeNull();
	expect(readUser(Buffer.from("GET / HTTP/1.1\r\n\r\n"))).toBeNull();
	// An attribute that says it is longer than the message.
	const broken = stun("casa:celular").subarray(2);
	broken.writeUInt16BE(400, 30);
	expect(readUser(broken)).toBeNull();
});
it("only accepts who wants to receive", () => {
	const checkOffer = (sdp: string) => cleanOffer(sdp) !== null;
	const offer = (...lines: string[]) => ["v=0", "s=-", ...lines, ""].join("\r\n");
	expect(checkOffer(offer("m=video 9 X 96", "a=recvonly", "m=audio 9 X 0", "a=recvonly"))).toBe(true);
	expect(checkOffer(offer("m=video 9 X 96", "a=recvonly", "m=audio 9 X 0", "a=sendrecv"))).toBe(false);
	expect(checkOffer(offer("m=audio 9 X 0", "a=sendonly"))).toBe(false);
	// Without saying, it would be both ways.
	expect(checkOffer(offer("m=video 9 X 96"))).toBe(false);
	expect(checkOffer(offer("a=recvonly", "m=video 9 X 96"))).toBe(false);
	expect(checkOffer(offer("m=video 9 X 96", "a=recvonly", "m=application 9 X 0", "a=recvonly"))).toBe(false);
	expect(checkOffer(offer())).toBe(false);
	expect(checkOffer(offer("m=video 9 X 96", "a=recvonly", `a=${"x".repeat(65536)}`))).toBe(false);
});
it("tells go2rtc no address of the phone, however it is written", () => {
	const lines = ["v=0", "o=- 1 2 IN IP4 192.168.0.7", "s=-", "t=0 0", "a=group:BUNDLE 0", "a=CANDIDATE:0", "m=video 9 UDP/TLS/RTP/SAVPF 96", "c=IN IP4 192.168.0.7", "a=rtcp:9 IN IP4 192.168.0.7", "a=ice-ufrag:abcd", "a=ice-pwd:x", "a=ice-options:trickle", "a=fingerprint:sha-256 AB", "a=setup:actpass", "a=mid:0", "a=recvonly", "a=rtcp-mux", "a=rtpmap:96 H264/90000", "a=fmtp:96 profile-level-id=42e01f",
		"a=candidate:1 1 udp 1 192.168.0.7 80 typ host", "a=Candidate:1 1 tcp 1 192.168.0.7 80 typ host tcptype passive", "a=remote-candidates:1 192.168.0.7 80", "a=end-of-candidates", "a=something:192.168.0.7"];
	const clean = ["v=0", "o=- 1 2 IN IP4 0.0.0.0", "s=-", "t=0 0", "a=group:BUNDLE 0", "m=video 9 UDP/TLS/RTP/SAVPF 96", "c=IN IP4 0.0.0.0", ...lines.slice(9, 19), ""].join("\r\n");
	for (const end of ["\r\n", "\n", "\r"]) expect(cleanOffer(lines.join(end) + end), JSON.stringify(end)).toBe(clean);
	expect(cleanOffer(lines.join("\n").replace("a=mid:0\n", "a=mid:0\ra=candidate:9 1 udp 1 192.168.0.7 80 typ host\n"))).toBe(clean);
	// A line that one side would read as two.
	expect(cleanOffer(lines.join("\r\n").replace("a=mid:0", "a=mid:0\u2028a=candidate:1"))).toBeNull();
});
it("the phone only learns the address in the house", async () => {
	const session = await direct.admit(answer("casa"));
	expect(session?.answer.match(/a=candidate.*/g)).toEqual([`a=candidate:1 1 tcp 1518280447 192.168.0.10 ${port} typ host tcptype passive`]);
	expect(session?.answer).not.toMatch(/127\.0\.0\.1|10\.9\.9\.9/);
	// Picture and sound share one connection, the one of the first of them.
	const both = await direct.admit(`${answer("dupla")}m=audio 9 UDP/TLS/RTP/SAVPF 0\r\na=ice-ufrag:dupla\r\na=sendonly\r\n`);
	const [, picture, sound] = both?.answer.split("m=") ?? [];
	expect(picture).toContain("a=candidate:1 1 tcp");
	expect(sound).not.toContain("a=candidate");
	home = undefined;
	expect(await direct.admit(answer("outra"))).toBeNull();
	expect(await direct.admit("v=0\r\n")).toBeNull();
});
it("carries the video both ways, even when the first message comes in pieces", async () => {
	await direct.admit(answer("casa"));
	const socket = call();
	const first = stun("casa:celular");
	for (const piece of [first.subarray(0, 1), first.subarray(1, 9), first.subarray(9)]) {
		socket.write(piece);
		await new Promise((done) => setTimeout(done, 20));
	}
	expect(String((await once(socket, "data"))[0])).toBe("video");
	expect(Buffer.concat(heard)).toEqual(first);
});
it("closes who does not say a name, or says one that nobody authorized, without touching the cameras", async () => {
	await direct.admit(answer("casa"));
	const [silent, stranger, garbage, huge] = [call(), call(), call(), call()];
	stranger.write(stun("outra:celular"));
	garbage.write("GET / HTTP/1.1\r\n\r\n");
	huge.write(Buffer.from([0xff, 0xff, 0, 1]));
	await Promise.all([silent, stranger, garbage, huge].map(closed));
	expect(arrived).toHaveLength(0);
});
it("refuses who is not in the house", async () => {
	await direct.admit(answer("casa"));
	friendly = false;
	const socket = call();
	socket.write(stun("casa:celular"));
	await closed(socket);
	expect(arrived).toHaveLength(0);
});
it("the end of the session closes the connection, and its name is worth nothing", async () => {
	const session = await direct.admit(answer("casa"));
	const socket = call();
	socket.write(stun("casa:celular"));
	await once(socket, "data");
	session?.end();
	await closed(socket);
	await vi.waitFor(() => expect(arrived[0].closed).toBe(true));
	const again = call();
	again.write(stun("casa:celular"));
	await closed(again);
	expect(arrived).toHaveLength(1);
});
it("many silent connections do not keep a good one out", async () => {
	await direct.admit(answer("casa"));
	const silent = Array.from({ length: 200 }, call);
	await Promise.all(silent.map((socket) => once(socket, "connect")));
	const socket = call();
	socket.write(stun("casa:celular"));
	expect(String((await once(socket, "data"))[0])).toBe("video");
});
it("turned off, closes everything", async () => {
	await direct.admit(answer("casa"));
	const socket = call();
	socket.write(stun("casa:celular"));
	await once(socket, "data");
	expect(direct.port()).toBe(port);
	await direct.close();
	await closed(socket);
	expect(direct.port()).toBeNull();
	expect(await direct.admit(answer("casa"))).toBeNull();
});
