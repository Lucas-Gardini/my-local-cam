// Opens the packaged app as a user would and controls it from outside, through the DevTools port.
// Usage: node scripts/installed.cjs <folder of the installed app> [new installer]
// With an installer, it updates the app already there, as the app does by itself, and checks the user's data.
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { WebSocket } = require("ws");
const { answers, freePort, startCamera } = require("./camera.cjs");
const { AFTER_UNLOCK, answerUpdates, definePassword, registerCamera, removeCamera, seeVideo, unlockByScreen } = require("./journey.cjs");

const PORT = 1984;
const PASSWORD = "somente-teste";

function checkKoffi(folder) {
	const code = 'const k = require(process.argv[1]); if (!k.load("pdh.dll").func("PdhCloseQuery", "uint32_t", ["void *"])) throw 1; console.log("ok")';
	const { stdout, stderr } = spawnSync(
		path.join(folder, "MyLocalCam.exe"),
		["-e", code, path.join(folder, "resources/app.asar/node_modules/koffi")],
		{ env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 30_000 },
	);
	assert.equal(stdout?.trim(), "ok", `O koffi não abre no pacote:\n${stderr}`);
}

async function open(command, profile) {
	const debug = await freePort();
	const options = [
		`--remote-debugging-port=${debug}`,
		`--user-data-dir=${profile}`,
		// The steps look for the texts in Portuguese, whatever the system speaks.
		"--lang=pt-BR",
		// Another window in front would make the page hidden, and the app closes hidden videos.
		"--disable-features=CalculateNativeWinOcclusion",
	];
	const child = spawn(command[0], [...command.slice(1), ...options], { stdio: "inherit" });
	const exited = once(child, "exit");
	let target;
	for (let i = 0; !target; i++) {
		if (i === 150 || child.exitCode !== null) {
			child.kill();
			throw new Error("O app não abriu a janela");
		}
		await wait(200);
		const pages = await fetch(`http://127.0.0.1:${debug}/json/list`).then((r) => r.json(), () => []);
		target = pages.find((page) => page.type === "page" && page.title === "MyLocalCam");
	}
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await once(socket, "open");
	const pending = new Map();
	socket.on("message", (data) => {
		const { id, result, error } = JSON.parse(data);
		pending.get(id)?.(error ? { exceptionDetails: error } : result);
		pending.delete(id);
	});
	socket.on("close", () => {
		for (const done of pending.values()) done({ exceptionDetails: { text: "A janela fechou" } });
		pending.clear();
	});
	let last = 0;
	return {
		async run(expression) {
			const answer = await new Promise((resolve) => {
				pending.set(++last, resolve);
				const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
				socket.send(JSON.stringify({ id: last, method: "Runtime.evaluate", params }));
			});
			const failure = answer.exceptionDetails;
			if (failure) throw new Error(failure.exception?.description ?? failure.text ?? failure.message);
			return answer.result.value;
		},
		/** Closes by the window's own button and expects nothing left behind. */
		async close() {
			void this.run(`[...document.querySelectorAll('.drag-region [title="Fechar"]')].at(-1).click()`).catch(() => {});
			const closed = await Promise.race([exited.then(() => true), wait(15_000, false)]);
			assert.equal(closed, true, "O app não fechou");
			assert.equal(await answers(PORT), false, "O go2rtc continuou aberto");
		},
		kill: () => child.kill(),
	};
}

/** Everything saved before the update must open after it. */
async function checkUpdate(command, installer) {
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mylocalcam-atualizar-"));
	const camera = await startCamera();
	let app;
	try {
		app = await open(command, profile);
		const saved = "Promise.all([myLocalCam.cameras.list(), myLocalCam.layouts.list()]).then(([c, l]) => JSON.stringify([c.map(c => [c.id, c.name]), l.map(l => [l.id, l.name, l.tiles.length])]))";
		const before = await app.run("myLocalCam.updates.state().then(s => s.version)");
		// By the API: the screens of an older version may be different.
		await app.run(`(async () => {
			await myLocalCam.settings.updatePreferences({ updateCheck: false })
			const { id } = await myLocalCam.cameras.create({ name: "Antiga", xaddrs: "", username: "", password: "", lowQualityUrl: ${JSON.stringify(camera.url)}, highQualityUrl: "" })
			const layout = await myLocalCam.layouts.getSelected()
			await myLocalCam.layouts.update({ ...layout, tiles: [{ id: "t", cameraId: id, x: 0, y: 0, width: 6, height: 4 }] })
			await myLocalCam.settings.setUnlockPassword(${JSON.stringify(PASSWORD)})
		})()`);
		const data = await app.run(saved);
		await app.close();
		// The same options of src/main/updates/selfInstall.ts, without opening the app at the end.
		const { status, error } = spawnSync(installer, ["--updated", "/S"], { timeout: 300_000 });
		assert.equal(status, 0, `O instalador falhou: ${error ?? status}`);
		app = await open(command, profile);
		const { version } = require("../package.json");
		await unlockByScreen(app.run, PASSWORD);
		assert.equal(await app.run("myLocalCam.updates.state().then(s => s.version)"), version, "A versão não mudou");
		assert.equal(await app.run("myLocalCam.updates.state().then(s => s.install.state)"), "idle", "A cópia instalada não se atualiza");
		assert.equal(await app.run(saved), data, "Os dados mudaram na atualização");
		await seeVideo(app.run, AFTER_UNLOCK);
		await app.close();
		app = undefined;
		console.log(`UPDATE PASS · ${before} → ${version}`);
	} finally {
		app?.kill();
		camera.stop();
	}
}

async function main() {
	// Starting the packaged app rewrites the Windows autostart entry, which the installed app shares.
	if (!process.env.CI) throw new Error("Só no CI: aqui mudaria o início automático do MyLocalCam instalado.");
	assert.equal(await answers(PORT), false, `A porta ${PORT} está ocupada: há outro MyLocalCam aberto`);
	const folder = path.resolve(process.argv[2]);
	if (process.argv[3]) return checkUpdate([path.join(folder, "MyLocalCam.exe")], path.resolve(process.argv[3]));
	checkKoffi(folder);
	console.log("koffi abre no pacote");

	const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mylocalcam-pacote-"));
	const command = [path.join(folder, "MyLocalCam.exe")];
	const camera = await startCamera();
	let app;
	try {
		app = await open(command, profile);
		await answerUpdates(app.run, "Desativar");
		const { version } = require("../package.json");
		assert.equal(await app.run("myLocalCam.updates.state().then(s => s.version)"), version, "O app mostra outra versão");
		await registerCamera(app.run, camera.url);
		await seeVideo(app.run);
		console.log("câmera cadastrada mostra vídeo");
		await definePassword(app.run, PASSWORD);
		await app.close();
		app = await open(command, profile);
		await unlockByScreen(app.run, PASSWORD);
		await seeVideo(app.run, AFTER_UNLOCK);
		console.log("abre bloqueado e desbloqueia");
		await removeCamera(app.run);
		await app.close();
		app = undefined;
		console.log("INSTALLED PASS");
	} finally {
		app?.kill();
		camera.stop();
	}
}
main().then(
	() => process.exit(0),
	(error) => {
		console.error(error);
		process.exit(1);
	},
);
