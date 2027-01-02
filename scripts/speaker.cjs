// A camera with a loudspeaker for the tests: RTSP with the clip and the way back of ONVIF, where G.711 arrives.
const { once } = require("node:events");
const net = require("node:net");
const { readFrames } = require("./camera.cjs");

const START = Buffer.from([0, 0, 1]);
/** The parts of a frame, without the marks between them. */
function partsOf(frame) {
	const parts = [];
	for (let at = frame.indexOf(START); at >= 0; ) {
		const next = frame.indexOf(START, at + 3);
		// The mark may have one more zero in front.
		const end = next > 0 && frame[next - 1] === 0 ? next - 1 : next;
		parts.push(frame.subarray(at + 3, next < 0 ? undefined : end));
		at = next;
	}
	return parts;
}

/** `heard` is called with the sound of each packet. `speaker: false` is a camera without one, and `refuses` one that does not accept the password. */
async function startSpeaker({ heard = () => {}, speaker = true, refuses = false, format = "PCMA" } = {}) {
	const frames = readFrames().map(partsOf);
	const sets = [7, 8].map((kind) => frames.flat().find((part) => (part[0] & 31) === kind).toString("base64"));
	const log = { open: 0, packets: 0, bytes: 0, refused: 0 };
	const sockets = new Set();
	const number = format === "PCMA" ? 8 : 0;
	const server = net.createServer((socket) => {
		sockets.add(socket);
		log.open++;
		let input = Buffer.alloc(0);
		let timer;
		let index = 0;
		let sequence = 0;
		const channels = {};
		socket.on("error", () => {});
		socket.on("close", () => {
			clearInterval(timer);
			sockets.delete(socket);
			log.open--;
		});
		function play() {
			timer = setInterval(() => {
				const parts = frames[index % frames.length];
				const time = (index++ * 9000) >>> 0;
				parts.forEach((part, at) => {
					const head = Buffer.alloc(16);
					head.set([0x24, channels.video]);
					head.writeUInt16BE(part.length + 12, 2);
					head.set([0x80, 96 | (at === parts.length - 1 ? 0x80 : 0)], 4);
					head.writeUInt16BE(sequence++ & 0xffff, 6);
					head.writeUInt32BE(time, 8);
					head.writeUInt32BE(1, 12);
					socket.write(Buffer.concat([head, part]));
				});
			}, 100);
		}
		function answer(text) {
			const [first, ...lines] = text.split("\r\n");
			const [method, url] = first.split(" ");
			const header = (name) => lines.find((line) => line.toLowerCase().startsWith(`${name}:`))?.slice(name.length + 1).trim();
			const extra = ["Session: 1"];
			let body = "";
			if (method === "OPTIONS") extra.push("Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN");
			if (method === "DESCRIBE") {
				body = ["v=0", "o=- 1 1 IN IP4 127.0.0.1", "s=camera", "t=0 0", "m=video 0 RTP/AVP 96", "a=rtpmap:96 H264/90000", `a=fmtp:96 packetization-mode=1;sprop-parameter-sets=${sets.join(",")}`, "a=control:video", "a=recvonly"]
					.concat(speaker && header("require") ? [`m=audio 0 RTP/AVP ${number}`, `a=rtpmap:${number} ${format}/8000`, "a=control:back", "a=sendonly"] : [])
					.join("\r\n") + "\r\n";
				extra.push(`Content-Base: rtsp://127.0.0.1:${server.address().port}/camera/`, "Content-Type: application/sdp", `Content-Length: ${body.length}`);
			}
			if (method === "SETUP") {
				const channel = Number(/interleaved=(\d+)/.exec(header("transport"))[1]);
				channels[url.endsWith("back") ? "back" : "video"] = channel;
				extra.push(`Transport: RTP/AVP/TCP;unicast;interleaved=${channel}-${channel + 1}`);
			}
			if (refuses && method !== "OPTIONS") {
				log.refused++;
				return socket.write(`RTSP/1.0 401 Unauthorized\r\nCSeq: ${header("cseq")}\r\nWWW-Authenticate: Basic realm="camera"\r\n\r\n`);
			}
			socket.write(`RTSP/1.0 200 OK\r\nCSeq: ${header("cseq")}\r\n${extra.join("\r\n")}\r\n\r\n${body}`);
			if (method === "PLAY" && channels.video !== undefined) play();
			if (method === "TEARDOWN") socket.end();
		}
		socket.on("data", (chunk) => {
			input = Buffer.concat([input, chunk]);
			while (input.length >= 4) {
				if (input[0] === 0x24) {
					const end = 4 + input.readUInt16BE(2);
					if (input.length < end) return;
					if (input[1] === channels.back) {
						const sound = Buffer.from(input.subarray(16, end));
						log.packets++;
						log.bytes += sound.length;
						heard(sound);
					}
					input = input.subarray(end);
				} else {
					const end = input.indexOf("\r\n\r\n");
					if (end < 0) return;
					const text = input.toString("utf8", 0, end);
					input = input.subarray(end + 4);
					answer(text);
				}
			}
		});
	}).listen(0, "127.0.0.1");
	await once(server, "listening");
	return {
		url: `rtsp://127.0.0.1:${server.address().port}/camera`,
		log,
		stop() {
			for (const socket of sockets) socket.destroy();
			server.close();
		},
	};
}
module.exports = { startSpeaker };
