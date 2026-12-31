// The recording server as it is built, with test cameras, its own folders and its own ports.
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { freePort, startCamera } = require("./camera.cjs");
const { startDvr } = require("./dvr.cjs");

const root = path.join(__dirname, "..");
const base = fs.mkdtempSync(path.join(os.tmpdir(), "mylocalcam-servico-"));
const disk = path.join(base, "discos", "teste");
const recorded = path.join(disk, "MyLocalCam");
const env = {
	...process.env,
	MYLOCALCAM_DADOS: path.join(base, "dados"),
	MYLOCALCAM_DISCOS: path.join(base, "discos"),
	MYLOCALCAM_CONTROLE: path.join(base, "controle.sock"),
	MYLOCALCAM_RECURSOS: path.join(root, "resources"),
};
const program = path.join(base, "servidor.mjs");
let service;
let output = "";

function start() {
	service = spawn(process.execPath, [program, "servico"], { env, stdio: ["ignore", "pipe", "pipe"] });
	for (const stream of [service.stdout, service.stderr]) stream.on("data", (text) => (output += text));
}
const command = (...args) => execFileSync(process.execPath, [program, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
async function until(check, message, time = 20_000) {
	for (const end = Date.now() + time; Date.now() < end; await wait(200)) {
		try {
			const value = await check();
			if (value) return value;
		} catch {}
	}
	throw new Error(message);
}
const files = () =>
	fs.readdirSync(recorded, { recursive: true }).map(String).filter((name) => name.endsWith(".mp4"));
const camera = (id, name, sourceType, source, xaddrs = "") => ({
	id, name, sourceType, xaddrs, username: "", password: "", lowQualitySource: source, highQualitySource: source,
	enabled: true, fitMode: "cover", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
});
/** go2rtc outlives a service that is killed. In the package, systemd ends it. */
function endBridge(port) {
	if (process.platform === "win32") {
		const pid = execFileSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" }).split("\n").find((line) => line.includes(`127.0.0.1:${port} `) && /LISTEN|ESCUTA/i.test(line))?.trim().split(/\s+/).at(-1);
		if (pid) execFileSync("taskkill", ["/pid", pid, "/f"], { stdio: "ignore" });
	} else execFileSync("pkill", ["-f", `127.0.0.1:${port}`]);
}

async function main() {
	const [api, rtc] = [await freePort(), await freePort()];
	fs.mkdirSync(env.MYLOCALCAM_DADOS);
	fs.mkdirSync(disk, { recursive: true });
	fs.writeFileSync(program, fs.readFileSync(path.join(root, "out-server/servidor.mjs"), "utf8").replaceAll("1984", api).replaceAll("8555", rtc));
	const rtsp = await startCamera();
	const dvr = await startDvr({ password: "segredo" });
	const refusing = await startDvr({ password: "outra" });
	try {
		start();
		await until(() => command("estado").includes("nenhum"), "O serviço não respondeu");
		const channel = (n, port) => `dvrip://admin:segredo@127.0.0.1:${port}?channel=${n}&subtype=0`;
		const backup = path.join(base, "backup.json");
		fs.writeFileSync(backup, JSON.stringify({
			format: "mylocalcam-backup", version: 1, layouts: [], selectedLayoutId: null,
			cameras: [
				camera("portao-1", "Portão", "rtsp", rtsp.url),
				camera("sala-1", "Sala", "dvrip", channel(0, dvr.port), `xm://127.0.0.1:${dvr.port}/:0`),
				...[0, 1, 2].map((n) => camera(`trancada-${n}`, `Trancada ${n}`, "dvrip", channel(n, refusing.port).replace("127.0.0.1", "localhost"), `xm://localhost:${refusing.port}/:${n}`)),
			],
		}));
		assert.match(command("importar", backup), /5 câmeras/);
		assert.throws(() => command("disco", "adicionar", disk), /montado/);
		assert.match(command("disco", "adicionar", disk, "--limite", "2GB"), /teste em uso/);
		await until(() => /Portão: gravando em teste/.test(command("estado")) && /Sala: gravando em teste/.test(command("estado")), "As câmeras não gravaram");
		await until(() => command("estado").match(/senha recusada/g)?.length === 3, "A senha recusada não apareceu");
		const store = fs.readFileSync(path.join(env.MYLOCALCAM_DADOS, "mylocalcam.json"), "utf8");
		assert.doesNotMatch(store, /segredo|127\.0\.0\.1/, "As conexões ficaram legíveis");

		await wait(7000); // a sync at every 5 seconds
		service.kill("SIGKILL");
		await once(service, "exit");
		endBridge(api);
		assert.equal(files().filter((name) => name.endsWith(".gravando.mp4")).length, 2);
		start();
		await until(() => files().filter((name) => name.endsWith(".gravando.mp4")).length === 2 && files().length === 4, "Os arquivos interrompidos não foram concluídos");
		for (const name of files().filter((entry) => !entry.endsWith(".gravando.mp4"))) {
			const file = path.join(recorded, name);
			const data = fs.readFileSync(file);
			assert.equal(data.subarray(4, 8).toString(), "ftyp");
			try {
				const frames = execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=nb_read_frames,codec_name", "-of", "csv=p=0", file], { encoding: "utf8" });
				console.log(`${name}: ${frames.trim()}`);
				assert.match(frames, /^h264,[3-9]\d|^h264,\d{3}/);
			} catch (error) {
				if (error.code !== "ENOENT") throw error;
			}
		}
		assert.ok(refusing.log.refused <= 2, `A senha recusada foi tentada ${refusing.log.refused} vezes`);

		assert.match(command("camera", "portão", "--som", "desligado"), /alterada/);
		await until(() => files().length === 5, "Mudar o som não abriu outro arquivo");
		assert.match(command("disco", "remover", "teste"), /continuam/);
		await until(() => files().every((name) => !name.endsWith(".gravando.mp4")), "O disco removido continuou em uso");
		assert.equal(files().length, 5);
		if (process.platform !== "win32") {
			service.kill("SIGTERM");
			const [code] = await once(service, "exit");
			assert.equal(code, 0);
		}
		assert.doesNotMatch(output, /segredo/);
		console.log(`SERVIDOR PASS · ${Math.round(process.uptime())} s`);
	} finally {
		service.kill("SIGKILL");
		try {
			endBridge(api);
		} catch {}
		for (const device of [rtsp, dvr, refusing]) device.stop();
		await wait(500);
		fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	}
}
main().then(
	() => process.exit(0),
	(error) => {
		console.error(output);
		console.error(error);
		process.exit(1);
	},
);
