// A DVR for the tests: speaks DVR-IP, shows the test clip live and has it "recorded" too.
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const net = require("node:net");
const { readFrames } = require("./camera.cjs");

const FPS = 10;
const LETTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const hash = (password) => {
	const digest = createHash("md5").update(password).digest();
	return Array.from({ length: 8 }, (_, i) => LETTERS[(digest[i * 2] + digest[i * 2 + 1]) % 62]).join("");
};
const seconds = (text) => Date.parse(`${text.replace(" ", "T")}Z`) / 1000;
/** The date inside a full frame, in six fields of a few bits each. */
const stamp = (time) => {
	const date = new Date(time * 1000);
	return (
		((date.getUTCFullYear() - 2000) << 26) | ((date.getUTCMonth() + 1) << 22) | (date.getUTCDate() << 17) |
		(date.getUTCHours() << 12) | (date.getUTCMinutes() << 6) | date.getUTCSeconds()
	) >>> 0;
};
function packet(id, payload) {
	const head = Buffer.alloc(20);
	head[0] = 255;
	head.writeUInt32LE(7, 4);
	head.writeUInt16LE(id, 14);
	head.writeUInt32LE(payload.length, 16);
	return Buffer.concat([head, payload]);
}
const json = (id, data) => packet(id, Buffer.from(`${JSON.stringify(data)}\n\0`));

/**
 * `files`: { FileName, BeginTime, EndTime }. `seeks: false` imitates a DVR that ignores the time
 * and always plays from the start of the file.
 */
async function startDvr({ password = "segredo", files = [], seeks = true, talkback = false, pace = 1000 / FPS, port = 0 } = {}) {
	const frames = readFrames();
	const log = { logins: 0, refused: 0, queries: [], plays: [], ptz: [], talkPackets: 0, open: 0 };
	const frame = (index, time) => {
		const data = frames[index % frames.length];
		// The clip has a full frame every second; the others depend on it.
		const key = data.includes(Buffer.from([0, 0, 1, 0x65])) || data.includes(Buffer.from([0, 0, 1, 0x67]));
		const head = Buffer.alloc(key ? 16 : 8);
		head.set([0, 0, 1, key ? 0xfc : 0xfd]);
		if (key) {
			head.set([2, FPS, 320 / 8, 0], 4);
			head.writeUInt32LE(stamp(time), 8);
			head.writeUInt32LE(data.length, 12);
		} else head.writeUInt32LE(data.length, 4);
		return Buffer.concat([head, data]);
	};
	const sockets = new Set();
	const server = net.createServer((socket) => {
		sockets.add(socket);
		log.open++;
		let timer;
		let input = Buffer.alloc(0);
		socket.on("error", () => {});
		socket.on("close", () => {
			clearInterval(timer);
			sockets.delete(socket);
			log.open--;
		});
		const send = (id, data) => {
			// Split in two, as real devices do.
			socket.write(packet(id, data.subarray(0, 700)));
			if (data.length > 700) socket.write(packet(id, data.subarray(700)));
		};
		const stream = (id, from, to, fast) => {
			let index = 0;
			clearInterval(timer);
			timer = setInterval(() => {
				for (let burst = 0; burst < (fast ? 50 : 1); burst++) {
					const time = from + index / FPS;
					if (time >= to) {
						clearInterval(timer);
						socket.write(packet(id, Buffer.alloc(0)));
						return;
					}
					send(id, frame(index++, Math.floor(time)));
				}
			}, pace);
		};
		const answers = {
			1000({ UserName, PassWord }) {
				const ok = UserName === "admin" && PassWord === hash(password);
				log[ok ? "logins" : "refused"]++;
				socket.write(json(1001, ok ? { Ret: 100, SessionID: "0x00000007", AliveInterval: 20 } : { Ret: 203 }));
			},
			1006: () => socket.write(json(1007, { Name: "KeepAlive", Ret: 100 })),
			1413: () => socket.write(json(1414, { Name: "OPMonitor", Ret: 100 })),
			1410: () => stream(1412, Math.floor(Date.now() / 1000), Number.POSITIVE_INFINITY),
			1434: () => socket.write(json(1435, { Ret: talkback ? 100 : 203 })),
			1430: () => socket.write(json(1431, { Ret: 100 })),
			1400({ OPPTZControl: { Command, Parameter: { Channel, Preset, Step } } }) {
				log.ptz.push(`${Command} ${Preset} ${Step} canal ${Channel}`);
				socket.write(json(1401, { Name: "OPPTZControl", Ret: 100 }));
			},
			1440({ OPFileQuery: query }) {
				log.queries.push(query);
				const found = files
					.filter((file) => (file.Channel ?? 0) === query.Channel && file.BeginTime < query.EndTime && file.EndTime > query.BeginTime)
					.slice(0, 64)
					.map(({ Channel: _, ...file }) => ({ DiskNo: 0, FileLength: "0x00001000", SerialNo: 0, ...file }));
				socket.write(json(1441, found.length ? { Name: "OPFileQuery", OPFileQuery: found, Ret: 100 } : { Ret: 119 }));
			},
			1424: () => socket.write(json(1425, { Name: "OPPlayBack", Ret: 100 })),
			1420({ OPPlayBack: { Action, StartTime, EndTime, Parameter } }) {
				if (Action.endsWith("Stop")) return clearInterval(timer);
				const file = files.find(({ FileName }) => FileName === Parameter.FileName);
				log.plays.push({ Action, StartTime, FileName: Parameter.FileName });
				if (!file) return socket.write(json(1421, { Ret: 119 }));
				stream(1426, seconds(seeks ? StartTime : file.BeginTime), seconds(EndTime), Action === "DownloadStart");
			},
		};
		socket.on("data", (chunk) => {
			input = Buffer.concat([input, chunk]);
			while (input.length >= 20 && input.length >= 20 + input.readUInt32LE(16)) {
				const end = 20 + input.readUInt32LE(16);
				const body = input.toString("utf8", 20, end).replace(/[\n\0]+$/, "");
				const command = input.readUInt16LE(14);
				if (command === 1432) log.talkPackets++;
				else answers[command]?.(JSON.parse(body));
				input = input.subarray(end);
			}
		});
	});
	server.listen(port, "127.0.0.1");
	await once(server, "listening");
	return {
		port: server.address().port,
		log,
		drop() {
			for (const socket of sockets) socket.destroy();
		},
		stop() {
			for (const socket of sockets) socket.destroy();
			server.close();
		},
	};
}
module.exports = { startDvr };
