// The recording server as it is built, with test cameras, its own folders and its own ports.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { startCamera } = require("./camera.cjs");
const { startDvr } = require("./dvr.cjs");
const { startServer } = require("./server-test.cjs");

let server;
const command = (...args) => server.command(...args);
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
	fs.readdirSync(path.join(server.disk, "MyLocalCam"), { recursive: true }).map(String).filter((name) => name.endsWith(".mp4"));
const camera = (id, name, sourceType, source, xaddrs = "") => ({
	id, name, sourceType, xaddrs, username: "", password: "", lowQualitySource: source, highQualitySource: source,
	enabled: true, fitMode: "cover", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
});
/** A phone in the network, with the page that the server itself delivers. */
async function checkPhone() {
	const { WebSocket } = require("ws");
	const { decodePairing } = require("../src/shared/pairingCode.ts");
	const { address, port, secret } = decodePairing(command("pair").split("\n")[0]);
	const tls = { rejectUnauthorized: false };
	const token = await new Promise((resolve, reject) => {
		const { request } = require("node:https");
		request({ host: address, port, path: "/parear", method: "POST", ...tls }, async (response) => {
			let body = "";
			for await (const chunk of response) body += chunk;
			resolve(JSON.parse(body).token);
		}).once("error", reject).end(JSON.stringify({ code: secret, name: "PC de teste" }));
	});
	const control = new WebSocket(`wss://${address}:${port}/controle`, { ...tls, headers: { Authorization: `Bearer ${token}` } });
	const waiting = new Map();
	control.on("message", (data) => {
		const { id, result, error } = JSON.parse(String(data));
		if (id) waiting.get(id)?.(error ? Promise.reject(new Error(error)) : result);
	});
	await once(control, "open");
	let count = 0;
	const ask = (channel, ...args) =>
		new Promise((resolve) => {
			waiting.set(++count, resolve);
			control.send(JSON.stringify({ id: count, page: "1", channel, language: "pt", args }));
		});
	assert.match(command("computer", "list"), /PC de teste: connected/);
	await ask("remote:update", { enabled: true, cameraIds: ["portao-1"] });
	await ask("remote:pair");
	const remote = await until(async () => {
		const state = await ask("remote:state");
		return state.port && state.pairing && state;
	}, "O acesso dos celulares não abriu");
	const origin = `http://127.0.0.1:${remote.port}`;
	assert.match(await (await fetch(origin)).text(), /MyLocalCam/);
	const paired = await fetch(`${origin}/api/pair`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ code: remote.pairing.code }) });
	assert.equal(paired.status, 204);
	const headers = { Cookie: paired.headers.get("set-cookie").split(";")[0], Origin: origin };
	const shown = await (await fetch(`${origin}/api/state`, { headers })).text();
	assert.match(shown, /Portão/);
	const now = new Date();
	const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
	const recorded = await until(async () => {
		const response = await fetch(`${origin}/api/gravacoes?camera=portao-1&dia=${day}&agora=1`, { headers });
		const { pieces } = await response.json();
		return pieces.length > 0 && pieces;
	}, "O celular não recebeu as gravações");
	const part = await fetch(`${origin}/gravacao?${new URLSearchParams({ camera: "portao-1", arquivo: recorded[0].file })}`, { headers: { ...headers, Range: "bytes=4-7" } });
	assert.deepEqual([part.status, await part.text()], [206, "ftyp"]);
	assert.equal((await fetch(`${origin}/api/gravacoes?camera=sala-1&dia=${day}`, { headers })).status, 404);
	assert.doesNotMatch(shown, /Sala|rtsp|segredo/);
	const video = new WebSocket(`${origin.replace("http", "ws")}/ws?camera=portao-1&quality=high`, { headers });
	video.once("open", () => video.send(JSON.stringify({ type: "mse", value: "avc1.640029,avc1.64002A,avc1.640033,mp4a.40.2" })));
	let bytes = 0;
	video.on("message", (data, binary) => (bytes += binary ? data.length : 0));
	await until(() => bytes > 10_000, "O vídeo não chegou ao celular");
	video.terminate();
	const ended = once(control, "close");
	command("computer", "remove", "PC de teste");
	await ended;
	console.log("celular e computador: ok");
}

/** Who comes from the internet, as nginx hands it over. */
async function checkOutside() {
	const { WebSocket } = require("ws");
	const net = require("node:net");
	const name = "cameras.example.org";
	const pair = (...cameras) => command("outside", "pair", ...cameras).match(/[A-Z0-9]{4}-[A-Z0-9]{4}/)[0];
	assert.throws(() => command("outside", "pair", "Nenhuma"), /No camera named/);
	const code = pair("portão");
	const redeem = (typed) => server.visit(name, "/api/pair", { method: "POST", body: JSON.stringify({ code: typed }) });
	assert.equal((await server.visit(name, "/api/state")).status, 401);
	assert.equal((await redeem("AAAA-AAAA")).status, 403);
	const { status, cookie } = await redeem(code);
	assert.equal(status, 204);
	assert.equal((await redeem(code)).status, 403, "O código valeu duas vezes");
	const headers = { Cookie: cookie };
	const shown = (await server.visit(name, "/api/state", { headers })).text;
	assert.deepEqual(JSON.parse(shown).cameras.map((entry) => entry.name), ["Portão"]);
	assert.doesNotMatch(shown, /Sala|rtsp|segredo|_low|_high/);
	assert.equal((await server.visit("outro.example.org", "/api/state", { headers })).status, 421);
	const open = (camera) => new WebSocket(`ws://${name}/ws?camera=${camera}&formats=avc1.640029,avc1.64002A,avc1.640033`, { headers: { ...headers, Origin: `https://${name}` }, createConnection: () => net.connect(server.entrance) });
	const [, refused] = await once(open("sala-1"), "unexpected-response");
	assert.equal(refused.statusCode, 404);
	const video = open("portao-1");
	let bytes = 0;
	video.on("message", (data, binary) => (bytes += binary ? data.length : 0));
	await until(() => bytes > 10_000, "O vídeo não chegou a quem vem da internet");
	assert.match(command("outside", "devices"), /1 camera, watching now, 203\.0\.113\.7/);
	// The recordings are another permission, and this phone does not have it.
	const now = new Date();
	const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
	const list = (camera, Cookie) => server.visit(name, `/api/gravacoes?camera=${camera}&dia=${day}`, { headers: { Cookie } });
	assert.equal((await list("portao-1", cookie)).status, 403);
	const other = await redeem(pair("portão", "--recordings"));
	assert.match(command("outside", "devices"), /1 camera, with recordings/);
	const { pieces } = JSON.parse((await list("portao-1", other.cookie)).text);
	const piece = (Cookie, file = pieces[0].file) => server.visit(name, `/gravacao?${new URLSearchParams({ camera: "portao-1", arquivo: file })}`, { headers: { Cookie, Range: "bytes=4-7" } });
	assert.deepEqual([(await piece(other.cookie)).status, (await piece(other.cookie)).text], [206, "ftyp"]);
	assert.equal((await piece(cookie)).status, 403);
	assert.equal((await piece(other.cookie, "../fora.json")).status, 404);
	assert.equal((await list("sala-1", other.cookie)).status, 404);
	command("outside", "revoke", command("outside", "devices").split("\n").find((line) => line.includes("with recordings")).trim().split(":")[0]);
	assert.equal((await piece(other.cookie)).status, 401);
	const ended = once(video, "close");
	command("outside", "revoke", command("outside", "devices").trim().split(":")[0]);
	await ended;
	assert.equal((await server.visit(name, "/api/state", { headers })).status, 401);
	assert.doesNotMatch(fs.readFileSync(path.join(server.data, "fora.json"), "utf8"), new RegExp(cookie.split("=")[1]));
	console.log("acesso fora de casa: ok");
}

async function main() {
	const rtsp = await startCamera();
	const dvr = await startDvr({ password: "segredo" });
	const refusing = await startDvr({ password: "outra" });
	try {
		server = await startServer();
		assert.match(command("status"), /none/);
		const channel = (n, port) => `dvrip://admin:segredo@127.0.0.1:${port}?channel=${n}&subtype=0`;
		const backup = path.join(server.base, "backup.json");
		fs.writeFileSync(backup, JSON.stringify({
			format: "mylocalcam-backup", version: 1, layouts: [], selectedLayoutId: null,
			cameras: [
				camera("portao-1", "Portão", "rtsp", rtsp.url),
				camera("sala-1", "Sala", "dvrip", channel(0, dvr.port), `xm://127.0.0.1:${dvr.port}/:0`),
				...[0, 1, 2].map((n) => camera(`trancada-${n}`, `Trancada ${n}`, "dvrip", channel(n, refusing.port).replace("127.0.0.1", "localhost"), `xm://localhost:${refusing.port}/:${n}`)),
			],
		}));
		assert.match(command("import", backup), /5 cameras/);
		assert.throws(() => command("disk", "add", server.disk), /mounted/);
		assert.match(command("disk", "add", server.disk, "--limit", "2GB"), /teste in use/);
		await until(() => /Portão: recording on teste/.test(command("status")) && /Sala: recording on teste/.test(command("status")), "As câmeras não gravaram");
		await until(() => command("status").match(/password rejected/g)?.length === 3, "A senha recusada não apareceu");
		const store = fs.readFileSync(path.join(server.data, "mylocalcam.json"), "utf8");
		assert.doesNotMatch(store, /segredo|127\.0\.0\.1/, "As conexões ficaram legíveis");

		// The page listens to the whole network, and a firewall would ask about it.
		if (process.platform === "linux") await checkPhone();

		await wait(7000); // a sync at every 5 seconds
		await server.kill();
		assert.equal(files().filter((name) => name.endsWith(".gravando.mp4")).length, 2);
		// The phone closes one file more.
		const known = files().length;
		server.linkOutside("cameras.example.org");
		await server.start();
		await until(() => files().filter((name) => name.endsWith(".gravando.mp4")).length === 2 && files().length === known + 2, "Os arquivos interrompidos não foram concluídos");
		for (const name of files().filter((entry) => !entry.endsWith(".gravando.mp4"))) {
			const file = path.join(server.disk, "MyLocalCam", name);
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
		await checkOutside();
		assert.ok(refusing.log.refused <= 2, `A senha recusada foi tentada ${refusing.log.refused} vezes`);

		assert.match(command("camera", "portão", "--audio", "off"), /updated/);
		await until(() => files().length === known + 3, "Mudar o som não abriu outro arquivo");
		assert.match(command("disk", "remove", "teste"), /kept/);
		await until(() => files().every((name) => !name.endsWith(".gravando.mp4")), "O disco removido continuou em uso");
		assert.equal(files().length, known + 3);
		if (process.platform !== "win32") {
			server.state.service.kill("SIGTERM");
			const [code] = await once(server.state.service, "exit");
			assert.equal(code, 0);
		}
		assert.doesNotMatch(server.state.output, /segredo/);
		console.log(`SERVER PASS · ${Math.round(process.uptime())} s`);
	} finally {
		for (const device of [rtsp, dvr, refusing]) device.stop();
		await server?.stop();
	}
}
main().then(
	() => process.exit(0),
	(error) => {
		console.error(server?.state.output);
		console.error(error);
		process.exit(1);
	},
);
