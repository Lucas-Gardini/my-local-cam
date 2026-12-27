// A camera for the tests: the bundled go2rtc serves a two-second H.264 clip as RTSP, in a loop.
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const { createServer } = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

const root = path.join(__dirname, "..");
// Every frame starts with this mark (access unit delimiter).
const MARK = Buffer.from([0, 0, 0, 1, 9]);

function readFrames() {
	const clip = fs.readFileSync(path.join(__dirname, "fixtures/camera.h264"));
	const frames = [];
	for (let start = 0; start >= 0; ) {
		const next = clip.indexOf(MARK, start + 1);
		frames.push(clip.subarray(start, next < 0 ? undefined : next));
		start = next;
	}
	return frames;
}

async function freePort() {
	const server = net.createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address();
	server.close();
	await once(server, "close");
	return port;
}

const answers = (port) =>
	new Promise((resolve) => {
		const socket = net.connect(port, "127.0.0.1");
		socket.once("connect", () => resolve(true)).once("error", () => resolve(false));
		socket.once("connect", () => socket.destroy());
	});

async function startCamera() {
	const frames = readFrames();
	const clip = createServer((_, response) => {
		let index = 0;
		const timer = setInterval(() => response.write(frames[index++ % frames.length]), 100);
		response.on("close", () => clearInterval(timer));
	}).listen(0, "127.0.0.1");
	await once(clip, "listening");
	const port = await freePort();
	const config = {
		api: { listen: "" },
		webrtc: { listen: "" },
		rtsp: { listen: `127.0.0.1:${port}` },
		streams: { camera: `http://127.0.0.1:${clip.address().port}/camera.h264` },
	};
	const file = process.platform === "win32" ? "go2rtc.exe" : `linux-${process.arch}/go2rtc`;
	const child = spawn(path.join(root, "resources/go2rtc", file), ["-c", JSON.stringify(config)], {
		stdio: "ignore",
		windowsHide: true,
	});
	for (let i = 0; !(await answers(port)); i++) {
		if (i === 50) throw new Error("A câmera de teste não abriu");
		await wait(100);
	}
	return {
		url: `rtsp://127.0.0.1:${port}/camera`,
		stop() {
			child.kill();
			clip.closeAllConnections();
			clip.close();
		},
	};
}
module.exports = { startCamera, freePort, answers, readFrames };
