// The recording server as it is built, alone in this computer: its own folders, its own ports and
// only the loopback address, so the system firewall has nothing to ask.
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { freePort } = require("./camera.cjs");

const root = path.join(__dirname, "..");
const node = process.env.SMOKE_NODE ?? process.execPath;

/** `mediaPort` is what go2rtc announces to the page: the port of the tunnel, and not its own. */
async function startServer({ mediaPort } = {}) {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), "mylocalcam-servico-"));
	const [api, rtc, port] = [await freePort(), await freePort(), await freePort()];
	const env = {
		...process.env,
		MYLOCALCAM_DADOS: path.join(base, "dados"),
		MYLOCALCAM_DISCOS: path.join(base, "discos"),
		MYLOCALCAM_CONTROLE: path.join(base, "controle.sock"),
		MYLOCALCAM_RECURSOS: path.join(root, "resources"),
		MYLOCALCAM_ENDERECO: "127.0.0.1",
		MYLOCALCAM_PORTA: String(port),
	};
	const disk = path.join(env.MYLOCALCAM_DISCOS, "teste");
	fs.mkdirSync(env.MYLOCALCAM_DADOS);
	fs.mkdirSync(disk, { recursive: true });
	const program = path.join(base, "servidor.mjs");
	const code = fs
		.readFileSync(path.join(root, "out-server/servidor.mjs"), "utf8")
		.replaceAll("1984", api)
		.replaceAll("8555", rtc)
		.replace(/candidates: \[`[^`]+`\]/, `candidates: ["127.0.0.1:${mediaPort ?? rtc}"]`);
	fs.writeFileSync(program, code);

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
		state.service = spawn(node, [program, "servico"], { env, stdio: ["ignore", "pipe", "pipe"] });
		for (const stream of [state.service.stdout, state.service.stderr]) stream.on("data", (text) => (state.output += text));
		for (let tries = 0; tries < 100; tries++) {
			await wait(200);
			try {
				return command("estado");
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
	await start();
	return {
		base, disk, data: env.MYLOCALCAM_DADOS, state, command, start, kill,
		async stop() {
			await kill();
			await wait(500);
			fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
		},
	};
}
module.exports = { startServer };
