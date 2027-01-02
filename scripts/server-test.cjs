// The recording server as it is built, alone in this computer: its own folders, its own ports and
// only the loopback address, so the system firewall has nothing to ask.
const { execFileSync, spawn } = require("node:child_process");
const { createCipheriv, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { freePort } = require("./camera.cjs");

const root = path.join(__dirname, "..");
const node = process.env.SMOKE_NODE ?? process.execPath;

/** `version` makes it look older. `mediaPort` is what go2rtc announces to the page: the port of the tunnel, and not its own. */
async function startServer({ mediaPort, version } = {}) {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), "mylocalcam-server-"));
	const [api, rtc, port, directPort] = [await freePort(), await freePort(), await freePort(), await freePort()];
	const env = {
		...process.env,
		MYLOCALCAM_DATA: path.join(base, "data"),
		MYLOCALCAM_CONTROL: path.join(base, "control.sock"),
		MYLOCALCAM_RESOURCES: path.join(root, "resources"),
		MYLOCALCAM_ADDRESS: "127.0.0.1",
		MYLOCALCAM_PORT: String(port),
		MYLOCALCAM_DIRECT_PORT: String(directPort),
		MYLOCALCAM_UPGRADE_SOCKET: path.join(base, "upgrade.sock"),
		MYLOCALCAM_UPGRADE_STATE: path.join(base, "upgrade.json"),
	};
	const disk = path.join(base, "discos", "teste");
	fs.mkdirSync(env.MYLOCALCAM_DATA);
	fs.mkdirSync(disk, { recursive: true });
	const program = path.join(base, "server.mjs");
	const code = fs
		.readFileSync(path.join(root, "out-server/server.mjs"), "utf8")
		.replaceAll("1984", api)
		.replaceAll("8555", rtc)
		.replace(/candidates: \[`[^`]+`\]/, `candidates: ["127.0.0.1:${mediaPort ?? rtc}"]`);
	const { version: own } = require("../package.json");
	fs.writeFileSync(program, version ? code.replaceAll(`"${own}"`, `"${version}"`) : code);

	const state = { service: null, output: "" };
	const command = (...args) => execFileSync(node, [program, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
	/** go2rtc outlives a service that is killed. In the package, systemd ends it. */
	function endBridge() {
		try {
			if (process.platform === "win32") {
				const pid = execFileSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" }).split("\n").find((line) => line.includes(`127.0.0.1:${api} `) && /LISTEN|ESCUTA/i.test(line))?.trim().split(/\s+/).at(-1);
				if (pid) execFileSync("taskkill", ["/pid", pid, "/f"], { stdio: "ignore" });
			} else execFileSync("pkill", ["-f", `127.0.0.1:${api}`]);
		} catch {}
	}
	async function start() {
		state.service = spawn(node, [program, "service"], { env, stdio: ["ignore", "pipe", "pipe"] });
		for (const stream of [state.service.stdout, state.service.stderr]) stream.on("data", (text) => (state.output += text));
		for (let tries = 0; tries < 100; tries++) {
			await wait(200);
			try {
				return command("status");
			} catch {}
		}
		throw new Error(`O serviço não respondeu\n${state.output}`);
	}
	async function kill() {
		if (state.service.exitCode === null && state.service.signalCode === null) {
			state.service.kill("SIGKILL");
			await once(state.service, "exit");
		}
		endBridge();
	}
	/** As if a VPS that never answers were linked. Only with the service stopped. */
	function linkOutside(name) {
		const iv = randomBytes(12);
		const cipher = createCipheriv("aes-256-gcm", fs.readFileSync(path.join(env.MYLOCALCAM_DATA, "chave")), iv);
		const data = Buffer.concat([cipher.update(JSON.stringify({ address: "127.0.0.1", port: 9, hostKey: "x", key: "x" })), cipher.final()]);
		const secret = Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
		fs.writeFileSync(path.join(env.MYLOCALCAM_DATA, "fora.json"), JSON.stringify({ enabled: true, link: { name, secret } }));
	}
	const place = (socket) => (process.platform === "win32" ? `\\\\.\\pipe\\${socket.replace(/[^\w.-]/g, "_")}` : socket);
	/** Where nginx delivers the visits. */
	const entrance = place(path.join(base, "fora.sock"));
	/** In place of systemd and of the program that installs. */
	const upgrade = {
		asked: [],
		tell: (state) => fs.writeFileSync(env.MYLOCALCAM_UPGRADE_STATE, JSON.stringify({ at: Date.now(), ...state })),
		async turnOn() {
			upgrade.server = net.createServer((client) => client.on("error", () => {}).on("data", (part) => upgrade.asked.push(String(part))));
			upgrade.server.listen(place(env.MYLOCALCAM_UPGRADE_SOCKET));
			await once(upgrade.server, "listening");
		},
	};
	/** One visit, as nginx hands it over. */
	const visit = (name, url, { method = "GET", headers = {}, body } = {}) =>
		new Promise((resolve, reject) => {
			const asked = http.request({ socketPath: entrance, path: url, method, headers: { Host: name, Origin: `https://${name}`, "X-Real-IP": "203.0.113.7", ...headers } }, async (response) => {
				let text = "";
				for await (const part of response) text += part;
				resolve({ status: response.statusCode, text, cookie: response.headers["set-cookie"]?.[0].split(";")[0] });
			});
			asked.once("error", reject);
			asked.end(body);
		});
	/** In place of nginx, for a real browser: a proxy that leads only to this server, in HTTPS. Returns its port. */
	async function openInternet(name) {
		const { key, certificate } = JSON.parse(fs.readFileSync(path.join(env.MYLOCALCAM_DATA, "certificado.json"), "utf8"));
		const sockets = new Set();
		const headersOf = (headers) => ({ ...headers, host: name, "x-real-ip": "203.0.113.8" });
		const state = { down: false, newer: false, slow: false, seen: [] };
		const nginx = https.createServer({ key, cert: certificate }, (asked, response) => {
			state.seen.push(asked.url);
			if (state.down) return response.writeHead(503).end();
			const sent = http.request({ socketPath: entrance, path: asked.url, method: asked.method, headers: headersOf(asked.headers) }, (answer) => {
				if (asked.url.startsWith("/gravacao?")) {
					response.writeHead(answer.statusCode, answer.headers);
					answer.on("error", () => response.destroy());
					response.on("close", () => sent.destroy());
					// A recording that takes long on the way.
					return (function deliver() {
						if (state.slow) setTimeout(deliver, 100);
						else answer.pipe(response);
					})();
				}
				if (!state.newer || asked.url !== "/worker.js") {
					response.writeHead(answer.statusCode, answer.headers);
					return answer.pipe(response);
				}
				// Any difference makes it another version.
				const { "content-length": _, ...headers } = answer.headers;
				response.writeHead(answer.statusCode, headers);
				answer.pipe(response, { end: false });
				answer.on("end", () => response.end("// newer"));
			});
			sent.once("error", () => response.writeHead(503).end());
			asked.pipe(sent);
		});
		nginx.on("upgrade", (asked, client, head) => {
			state.seen.push(asked.url);
			if (state.down) return client.destroy();
			const home = net.connect(entrance);
			const lines = Object.entries(headersOf(asked.headers)).map(([header, value]) => `${header}: ${value}`);
			home.write(`GET ${asked.url} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
			home.write(head);
			home.pipe(client).pipe(home);
			for (const [one, other] of [[home, client], [client, home]]) one.on("error", () => other.destroy()).on("close", () => other.destroy());
		});
		const proxy = http.createServer().on("connect", (asked, client) => {
			if (asked.url !== `${name}:443`) return client.destroy();
			client.write("HTTP/1.1 200 OK\r\n\r\n");
			nginx.emit("connection", client);
		});
		for (const each of [nginx, proxy]) each.on("connection", (client) => {
			sockets.add(client);
			client.on("error", () => {}).on("close", () => sockets.delete(client));
		});
		proxy.listen(0, "127.0.0.1");
		await once(proxy, "listening");
		return Object.assign(state, {
			port: proxy.address().port,
			/** The house loses its connection, and nobody is told. */
			drop() {
				state.down = true;
				for (const client of sockets) client.destroy();
			},
			close() {
				proxy.close();
				for (const client of sockets) client.destroy();
			},
		});
	}
	await start();
	return {
		openInternet, linkOutside, entrance, visit, upgrade,
		base, disk, data: env.MYLOCALCAM_DATA, state, command, start, kill,
		async stop() {
			await kill();
			upgrade.server?.close();
			await wait(500);
			fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
		},
	};
}
module.exports = { startServer };
