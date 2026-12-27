// Exercise a private copy of the Electron build. Never open the operator's profile or ports.
// Run by Node, it opens all parts at the same time, each with its own profile and ports.
const { spawn } = require("node:child_process");
const PARTS = { telas: [39184, 39555], bloqueio: [39284, 39655], cameras: [39384, 39755] };
if (!process.versions.electron) {
	const runs = Object.keys(PARTS).map(
		(part) =>
			new Promise((resolve) => {
				const child = spawn(require("electron"), [__filename, part], { stdio: "inherit" });
				child.once("exit", (code) => resolve(code === 0));
			}),
	);
	Promise.all(runs).then((passed) => process.exit(passed.every(Boolean) ? 0 : 1));
	return;
}
const part = process.argv.at(-1);
const [API_PORT, RTC_PORT] = PARTS[part];
const { app, dialog, powerMonitor } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { startCamera } = require("./camera.cjs");
const { AFTER_UNLOCK, answerUpdates, fill, until, lockByHand, registerCamera, removeCamera, seeVideo, unlockByScreen } = require("./journey.cjs");
const base = fs.mkdtempSync(path.resolve("node_modules/.mylocalcam-smoke-"));
app.setPath("userData", base);
app.setPath("sessionData", base);
app.setLoginItemSettings = () => {};
process.env.TEMP = base;
process.env.TMP = base;
delete process.env.ELECTRON_RENDERER_URL;
fs.writeFileSync(
	path.join(base, "package.json"),
	'{"type":"module","name":"mylocalcam-test","version":"0.0.1"}',
);
for (const folder of ["main", "preload", "renderer"])
	fs.cpSync("out/" + folder, path.join(base, folder), { recursive: true });
for (const file of ["main/index.js", "renderer/index.html"]) {
	const dest = path.join(base, file);
	fs.writeFileSync(
		dest,
		fs.readFileSync(dest, "utf8").replaceAll("1984", API_PORT).replaceAll("8555", RTC_PORT),
	);
}
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
let result = 1;
let camera;
// The tests never reach GitHub: the answer comes from here.
const { fetch: realFetch } = globalThis;
let online = false;
let queries = 0;
globalThis.fetch = async (url, options) => {
	if (!String(url).startsWith("https://github.com/")) return realFetch(url, options);
	queries++;
	if (!online) throw new Error("sem internet");
	return new Response(null, { status: 302, headers: { location: String(url).replace("/latest", "/tag/v999.0.0") } });
};
// The real idle time would lock the session midway when nobody is using the computer.
powerMonitor.getSystemIdleTime = () => 0;

const page = (run) => run("document.querySelector('[aria-current=page]').title");
const click = async (run, label) => {
	await run(`{
		const label = ${JSON.stringify(label)}
		const button = [...document.querySelectorAll("button")].find(b => b.title === label || b.textContent.trim() === label)
		if (!button) throw Error("Botão ausente: " + label)
		button.click()
	}`);
	await wait(200);
};
const escape = async (run) => {
	await run(`(document.activeElement ?? document.body).dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))`);
	await wait(120);
};
const asking = (run) => run('document.querySelector("dialog[open]")?.innerText.includes("Descartar") ?? false');

async function checkUnsaved(run) {
	await click(run, "Câmeras");
	await run(`{
		const input = document.querySelector("#camera-name")
		input.focus()
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"Garagem")
		input.dispatchEvent(new Event("input",{bubbles:true}))
	}`);
	await wait(120);
	await escape(run);
	assert.equal(await page(run), "Câmeras", "Esc no campo não sai da página");
	assert.equal(await run("document.activeElement === document.body"), true);
	await escape(run);
	assert.equal(await asking(run), true, "Esc com alterações pergunta");
	await escape(run);
	assert.equal(await page(run), "Câmeras");
	await click(run, "Continuar editando");
	assert.equal(await run('document.querySelector("#camera-name").value'), "Garagem");
	await click(run, "Ao vivo");
	assert.equal(await asking(run), true, "A barra lateral pergunta");
	await click(run, "Descartar");
	assert.equal(await page(run), "Ao vivo");
	await click(run, "Câmeras");
	await escape(run);
	assert.equal(await page(run), "Ao vivo", "Esc sem alterações sai");
}

async function checkRemovals(run) {
	// Port 9 on loopback refuses at once: no real camera is contacted.
	await run(`(async () => {
		const { id } = await myLocalCam.cameras.create({ name: "Portão", xaddrs: "", username: "ana", password: "key",
			lowQualityUrl: "rtsp://127.0.0.1:9/sd", highQualityUrl: "rtsp://127.0.0.1:9/hd" })
		const layout = await myLocalCam.layouts.getSelected()
		await myLocalCam.layouts.update({ ...layout, tiles: [{ id: "t", cameraId: id, x: 2, y: 0, width: 5, height: 3 }] })
		await myLocalCam.layouts.create({ name: "Outro" })
	})()`);
	const data = () =>
		run("Promise.all([myLocalCam.layouts.list(), myLocalCam.layouts.getSelected(), myLocalCam.cameras.list()])");
	const text = () => run("document.body.innerText");
	const before = await data();
	await click(run, "Câmeras");
	assert.match(await text(), /Não verificada/i);
	assert.doesNotMatch(await text(), /Sem sinal/i);
	await click(run, "Verificar agora");
	for (let i = 0; i < 40 && !/Sem sinal/i.test(await text()); i++) await wait(100);
	assert.match(await text(), /Sem sinal/i);
	await run('[...document.querySelectorAll("aside li button")].find(b => b.innerText.includes("Portão")).click()');
	await wait(200);
	await click(run, "Remover");
	assert.equal((await data())[2].length, 0);
	await click(run, "Desfazer");
	const [layouts, , cameras] = await data();
	assert.deepEqual(layouts, before[0]);
	assert.equal(cameras[0].id, before[2][0].id);
	assert.equal(await run(`myLocalCam.cameras.getEditable(${JSON.stringify(cameras[0].id)}).then(c => c.username)`), "ana");
	await click(run, "Ao vivo");
	await click(run, "Editar layout");
	await wait(300);
	const saved = await data();
	await click(run, "Excluir");
	assert.equal((await data())[0].length, 1);
	await click(run, "Desfazer");
	// The editor saves the layout again when it opens, so only the date may differ.
	const places = ([layouts, selected]) =>
		JSON.parse(JSON.stringify([layouts, selected], (key, value) => (key === "updatedAt" ? undefined : value)));
	assert.deepEqual(places(await data()), places(saved));
	await run(`myLocalCam.cameras.remove(${JSON.stringify(cameras[0].id)})`);
	await click(run, "Ao vivo");
}

/** A layout with no cameras offers all of them at once. */
async function checkEmptyLayout(run) {
	await run(`myLocalCam.cameras.create({ name: "Portão", xaddrs: "", username: "", password: "",
		lowQualityUrl: "rtsp://127.0.0.1:9/sd", highQualityUrl: "" })`);
	await wait(300);
	await click(run, "Adicionar todas");
	const [layout, [camera]] = await run("Promise.all([myLocalCam.layouts.getSelected(), myLocalCam.cameras.list()])");
	assert.deepEqual(layout.tiles.map((tile) => tile.cameraId), [camera.id]);
	assert.equal(await run("document.querySelectorAll('.camera-card').length"), 1);
	await run(`myLocalCam.cameras.remove(${JSON.stringify(camera.id)})`);
	await wait(200);
}

async function checkBrand(run) {
	await click(run, "Câmeras");
	await fill(run, "#brand", "hikvision");
	await fill(run, "#brand-host", "127.0.0.1:9");
	await click(run, "Preencher URLs");
	assert.deepEqual(await run('["#camera-high", "#camera-low"].map(s => document.querySelector(s).value)'), [
		"rtsp://127.0.0.1:9/Streaming/Channels/101",
		"rtsp://127.0.0.1:9/Streaming/Channels/102",
	]);
	await fill(run, "#camera-low", "rtsp://127.0.0.1:9/outro");
	assert.equal(await run('document.querySelector("#camera-low").value'), "rtsp://127.0.0.1:9/outro", "As URLs podem ser editadas");
	await click(run, "Ao vivo");
	await click(run, "Descartar");
}

async function checkDvr(run) {
	await click(run, "Câmeras");
	await click(run, "Adicionar DVR");
	await fill(run, "#dvr-address", "127.0.0.1:9");
	await fill(run, "#dvr-user", "admin");
	await fill(run, "#dvr-name", "Loja");
	await fill(run, "#dvr-count", "3");
	await click(run, "Buscar canais");
	// Nothing answers on this port: no channel comes checked, but they can be chosen by hand.
	await until(run, 'document.body.innerText.includes("Busca concluída")', "A busca de canais não terminou", 40_000);
	const boxes = '[...document.querySelectorAll("[aria-label^=\'Cadastrar canal\']")]';
	assert.deepEqual(await run(`${boxes}.map(box => box.checked)`), [false, false, false]);
	await run(`${boxes}[0].click()`);
	await run(`${boxes}[2].click()`);
	await click(run, "Cadastrar 2 canais");
	await until(run, 'myLocalCam.layouts.getSelected().then(l => l.name === "Loja" && l.tiles.length === 2)', "O layout do DVR não foi criado");
	await until(run, '!document.querySelector("#dvr-address")', "A tela do DVR não fechou");
	assert.deepEqual(await run('myLocalCam.cameras.list().then(list => list.slice(-2).map(c => c.name))'), ["Loja · Canal 1", "Loja · Canal 3"]);

	await click(run, "Adicionar DVR");
	await fill(run, "#dvr-address", "127.0.0.1:9");
	await fill(run, "#dvr-count", "3");
	await click(run, "Buscar canais");
	await until(run, 'document.body.innerText.includes("Busca concluída")', "A segunda busca não terminou", 40_000);
	assert.deepEqual(await run(`${boxes}.map(box => box.disabled)`), [true, false, true], "Canais cadastrados não podem repetir");
	await run('document.querySelector("[aria-label=\\"Fechar DVR\\"]").click()');
}

async function checkShortcuts(run) {
	const press = async (key, options = {}) => {
		await run(`(document.activeElement ?? document.body).dispatchEvent(
			new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(options)} }))`);
		await wait(250);
	};
	const expanded = () => run('document.querySelector(".fixed .camera-card")?.getAttribute("aria-label") ?? null');
	const [first, other] = await run("myLocalCam.layouts.list().then(list => list.map(l => l.id))");
	assert.ok(other, "checkRemovals deixa dois layouts");
	const ids = await run(`(async () => {
		const ids = []
		for (const name of ["Um", "Dois", "Três"]) ids.push((await myLocalCam.cameras.create({ name, xaddrs: "", username: "", password: "",
			lowQualityUrl: "rtsp://127.0.0.1:9/" + name.length, highQualityUrl: "" })).id)
		return ids
	})()`);
	await wait(300);
	await click(run, "Adicionar todas");
	await wait(200);
	const chosen = () => run("myLocalCam.layouts.getSelected().then(l => l.tiles.map(t => t.quality ?? null))");
	assert.equal(await run(`document.querySelectorAll('[title="Trocar para SD"]').length`), 3, "A grade abre em HD");
	await click(run, "Trocar para SD");
	assert.deepEqual(await chosen(), ["low", null, null], "A qualidade é salva só naquela câmera");
	await click(run, "Câmeras");
	await click(run, "Ao vivo");
	await until(run, `document.querySelectorAll('[title="Trocar para HD"]').length === 1`, "A qualidade escolhida se perdeu");
	await click(run, "Voltar à qualidade padrão");
	assert.deepEqual(await chosen(), [null, null, null]);
	await press("2");
	assert.equal(await expanded(), "Dois");
	await press("ArrowRight");
	assert.equal(await expanded(), "Três");
	await press("ArrowRight");
	assert.equal(await expanded(), "Um", "Depois da última vem a primeira");
	assert.equal(await run("document.querySelectorAll('.fixed .camera-card').length"), 1, "A câmera anterior continuou aberta");
	await press("Escape");
	assert.equal(await expanded(), null);
	await press("?");
	assert.match(await run("document.querySelector('dialog[open]').innerText"), /Atalhos do teclado/);
	await press("1");
	assert.equal(await expanded(), null, "O número agiu por trás do diálogo");
	await run("document.querySelector('dialog[open]').close()");
	await press("1");
	await press("2", { ctrlKey: true });
	assert.equal(await run("myLocalCam.layouts.getSelected().then(l => l.id)"), other);
	assert.equal(await expanded(), null, "Trocar de layout volta para a grade");
	await press("1", { ctrlKey: true });
	assert.equal(await run("myLocalCam.layouts.getSelected().then(l => l.id)"), first);
	await run(`(async () => { for (const id of ${JSON.stringify(ids)}) await myLocalCam.cameras.remove(id); })()`);
	await wait(300);
}

async function checkLayoutName(run) {
	await click(run, "Editar layout");
	const type = (value) =>
		run(`{
			const input = document.querySelector("#layout-name")
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(value)})
			input.dispatchEvent(new Event("input",{bubbles:true}))
		}`).then(() => wait(150));
	// A hidden window has no focus, so the events are sent by hand.
	const send = (event) => run(`document.querySelector("#layout-name").dispatchEvent(${event})`).then(() => wait(150));
	const leave = () => send('new FocusEvent("focusout",{bubbles:true})');
	const shown = () => run('document.querySelector("#layout-name").value');
	const saved = () => run("myLocalCam.layouts.getSelected().then(l => l.name)");
	const original = await saved();
	await type("");
	assert.equal(await shown(), "", "O nome pode ficar vazio durante a edição");
	await type("Sala");
	assert.equal(await saved(), original, "Digitar não grava");
	await send('new KeyboardEvent("keydown",{key:"Enter",bubbles:true})');
	assert.equal(await saved(), "Sala", "Enter grava");
	await type("  ");
	await leave();
	assert.equal(await shown(), "Sala", "Vazio volta ao nome anterior");
	await type("Quintal");
	// Another change right after leaving the field must not bring the old name back.
	await run(`(async () => {
		document.querySelector("#layout-name").dispatchEvent(new FocusEvent("focusout",{bubbles:true}));
		await null; // real events never share a microtask checkpoint
		[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Tira").click()
	})()`);
	await wait(200);
	assert.equal(await saved(), "Quintal", "Sair do campo grava");
	await click(run, "Ao vivo");
}
async function checkSystemLock(run) {
	const locked = () => run("myLocalCam.session.state().then(s=>s.locked)");
	powerMonitor.emit("lock-screen");
	assert.equal(await locked(), false, "A opção vem desligada");
	await click(run, "Configurações");
	await run('document.querySelector("[aria-label=\'Bloquear junto com o sistema\']").click()');
	await wait(200);
	powerMonitor.emit("lock-screen");
	assert.equal(await locked(), true, "O app não bloqueou junto com o sistema");
	await unlockByScreen(run, "test-only");
}
async function checkUpdates(run) {
	const text = () => run("document.body.innerText");
	await click(run, "Configurações");
	await click(run, "Procurar atualização");
	assert.match(await text(), /Não foi possível consultar o GitHub/);
	online = true;
	await click(run, "Procurar atualização");
	assert.match(await text(), /A 999\.0\.0 está disponível/);
	await click(run, "Ao vivo");
	assert.match(await text(), /MyLocalCam 999\.0\.0 disponível/);
	await click(run, "Agora não");
	assert.doesNotMatch(await text(), /999/);
	await click(run, "Câmeras");
	await click(run, "Configurações");
	await click(run, "Ao vivo");
	assert.doesNotMatch(await text(), /999/, "O aviso dispensado voltou");
}
async function checkScreens(run) {
	await checkUpdates(run);
	await checkUnsaved(run);
	await checkRemovals(run);
	await checkEmptyLayout(run);
	await checkShortcuts(run);
	await checkBrand(run);
	await checkLayoutName(run);
	await run("document.querySelector('[title=\"Editar layout\"]').click()");
	await wait(120);
	assert.equal(
		await run("document.querySelector('[title=\"Editar layout\"]').getAttribute('aria-current')"),
		"page",
	);
	assert.equal(await run("Boolean(document.querySelector('[aria-label=\"Voltar para as câmeras\"]'))"), true);
	await run("document.querySelector('[aria-label=\"Voltar para as câmeras\"]').click()");
	await wait(120);
	await click(run, "Configurações");
	assert.match(await run("document.body.innerText"), /Backup e restauração/);
	const [exportStyle, passwordStyle] = await run(`
		["Exportar sem senha", "Definir senha"].map(label => {
			const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === label)
			const css = getComputedStyle(button)
			return [css.backgroundColor, css.color, css.fontSize, css.fontWeight, css.padding, css.borderRadius]
		})
	`);
	assert.deepEqual(exportStyle, passwordStyle);
	await checkDvr(run);
}
async function checkAlerts(run) {
	const saved = () => run("myLocalCam.settings.getPreferences().then(p => p.offlineAlerts)");
	assert.deepEqual(await saved(), { cameraIds: [], minutes: 2, back: false }, "Os avisos vêm desligados");
	await click(run, "Configurações");
	const box = `[...document.querySelectorAll("fieldset")].find(f => f.innerText.includes("Avisar quando cair"))?.querySelector("input")`;
	await until(run, `Boolean(${box})`, "Sem a câmera na lista de avisos");
	await run(`${box}.click()`);
	await fill(run, "#alert-minutes", "5");
	const [{ id }] = await run("myLocalCam.cameras.list()");
	assert.deepEqual(await saved(), { cameraIds: [id], minutes: 5, back: false });
	await run(`${box}.click()`);
	await click(run, "Ao vivo");
}
/** The first time asks for the folder. Then every photo goes straight to it. */
async function checkPhotos(run) {
	const folder = path.join(base, "fotos");
	fs.mkdirSync(folder);
	dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
	await click(run, "Fotografar todas");
	await until(run, 'document.body.innerText.includes("1 foto salva")', "A foto não foi salva");
	dialog.showOpenDialog = () => assert.fail("Perguntou a pasta de novo");
	await click(run, "Salvar quadro PNG (S)");
	for (let i = 0; i < 25 && fs.readdirSync(folder).length < 2; i++) await wait(200);
	const files = fs.readdirSync(folder);
	assert.equal(files.length, 2, "O botão da câmera não usou a pasta");
	for (const file of files) {
		assert.match(file, /^.+ \d{4}-\d\d-\d\d \d\d-\d\d-\d\d( \(2\))?\.png$/);
		assert.equal(fs.readFileSync(path.join(folder, file)).readUInt32BE(16), 320, "A foto não tem o tamanho do vídeo");
	}
	await run("myLocalCam.photos.forgetFolder()");
}
/** Paused in Cameras, brought back from the grid. */
async function checkPause(run) {
	await click(run, "Câmeras");
	await run('document.querySelector("aside li button").click()');
	await until(run, `Boolean([...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Pausar"))`, "Sem o botão Pausar");
	await click(run, "Pausar");
	await until(run, 'document.querySelector("aside li button").innerText.toUpperCase().includes("PAUSADA")', "A lista não mostra a pausa");
	await click(run, "Ao vivo");
	await until(run, 'Boolean(document.querySelector("[aria-label$=pausada]"))', "O layout não mostra a pausa");
	assert.equal(await run('Boolean(document.querySelector("video, .camera-card"))'), false, "A câmera pausada tem vídeo aberto");
	const streams = await (await realFetch(`http://127.0.0.1:${API_PORT}/api/streams`)).json();
	assert.deepEqual(Object.keys(streams), [], "A câmera pausada continua no go2rtc");
	await click(run, "Ativar");
	await seeVideo(run);
}
async function checkCameras(run) {
	camera = await startCamera();
	await registerCamera(run, camera.url);
	await seeVideo(run);
	await checkPause(run);
	await checkPhotos(run);
	await checkAlerts(run);
}
async function checkLock(run, win) {
	camera = await startCamera();
	await registerCamera(run, camera.url);
	await seeVideo(run);
	await run("document.querySelector('[title=Configurações]').click()");
	await wait(250);
	await run(`{
		const select = document.querySelector("#idle-minutes")
		if (select.disabled) throw Error("Tempo indisponível")
		select.value = "1"
		select.dispatchEvent(new Event("change", {bubbles:true}))
	}`);
	await wait(100);
	assert.equal(await run("document.activeElement.placeholder"), "Crie uma senha");
	assert.equal(await run("myLocalCam.settings.getPreferences().then(p=>p.idleMinutes)"), 0);
	await run(`{
		const form = document.activeElement.form
		for(const input of form.querySelectorAll("input[type=password]")){
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"test-only")
			input.dispatchEvent(new Event("input",{bubbles:true}))
		}
		form.requestSubmit()
	}`);
	await wait(400);
	assert.equal(await run("myLocalCam.settings.getPreferences().then(p=>p.idleMinutes)"), 1);
	assert.equal(
		await run('myLocalCam.settings.setUnlockPassword(null,"wrong").then(()=>false,()=>true)'),
		true,
	);
	powerMonitor.getSystemIdleTime = () => 90;
	await wait(2300);
	assert.equal(await run("myLocalCam.session.state().then(s=>s.locked)"), true);
	assert.equal(await run("myLocalCam.cameras.list().then(()=>false,()=>true)"), true);
	// A page that falls comes back by itself, and still locked.
	const back = new Promise((resolve) => win.webContents.once("did-finish-load", resolve));
	win.webContents.forcefullyCrashRenderer();
	await back;
	await wait(500);
	assert.equal(await run("myLocalCam.session.state().then(s=>s.locked)"), true);
	assert.equal(await run("Boolean(document.querySelector('input[type=password]'))"), true);
	assert.equal(await run("myLocalCam.cameras.list().then(()=>false,()=>true)"), true);
	powerMonitor.emit("resume");
	await wait(500);
	assert.equal(await run("myLocalCam.bridge.getStatus().then(()=>false,()=>true)"), true, "Voltar da suspensão não desbloqueia");
	powerMonitor.getSystemIdleTime = () => 0;
	await unlockByScreen(run, "test-only");
	await seeVideo(run, AFTER_UNLOCK);
	await lockByHand(run, "test-only");
	await checkSystemLock(run);
	await click(run, "Ao vivo");
	await seeVideo(run, AFTER_UNLOCK);
	await removeCamera(run);
	for (let i = 0; i < 30; i++) {
		if (await run("myLocalCam.bridge.getStatus().then(s=>s.state==='ready')")) break;
		await wait(200);
	}
	assert.equal(await run("myLocalCam.bridge.getStatus().then(s=>s.state)"), "ready");
	await run('myLocalCam.settings.setUnlockPassword(null,"test-only")');
}
app.once("before-quit", () => {
	camera?.stop();
	process.exitCode = result;
});
app.on("browser-window-created", (_, win) => {
	// Off the screen but shown: a hidden page does not play video.
	win.show = () => win.showInactive();
	win.setPosition(-6000, 100);
	win.webContents.once("did-finish-load", async () => {
		try {
			const run = (code) => win.webContents.executeJavaScript(code);
			await until(run, "Boolean(document.querySelector('[aria-label=\"Navegação principal\"]'))", "A interface não abriu");
			assert.equal(await run("document.title"), "MyLocalCam");
			await until(run, "document.querySelector('aside img').naturalWidth > 0", "O logo não carregou");
			assert.deepEqual(await run("myLocalCam.bridge.getStatus().then(({ state, message }) => [state, message ?? null])"), ["ready", null]);
			// The first connection of a new profile waits for its cookie file, which takes seconds on a slow disk.
			assert.equal(
				await run(`new Promise(resolve=>{
 const socket=new WebSocket("ws://127.0.0.1:${API_PORT}/api/ws?src=smoke")
 socket.onopen=()=>{socket.close();resolve(true)}
 socket.onerror=()=>resolve(false)
 setTimeout(()=>resolve(false),15000)
 })`),
				true,
			);
			assert.equal(queries, 0, "O app consultou a internet antes da resposta");
			await answerUpdates(run, part === "telas" ? "Manter ativado" : "Desativar");
			assert.equal(queries, part === "telas" ? 1 : 0);
			for (const selector of ["[title=Câmeras]", "[title=Configurações]"]) {
				await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
				await until(
					run,
					`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-current') === "page"`,
					`${selector} não abriu`,
				);
				assert.equal(await run("Boolean(document.querySelector('[aria-label=\"Voltar para as câmeras\"]'))"), true);
				await run("document.querySelector('[title=\"Ao vivo\"]').click()");
				await until(run, "document.querySelector('[title=\"Ao vivo\"]').getAttribute('aria-current') === \"page\"", "Ao vivo não abriu");
			}
			await { telas: checkScreens, bloqueio: checkLock, cameras: checkCameras }[part](run, win);
			console.log(`SMOKE PASS · ${part} · ${Math.round(process.uptime())} s`);
			result = 0;
		} catch (error) {
			console.error(error);
		} finally {
			if (result) console.error(`SMOKE FAILED · ${part}`);
			win.close();
		}
	});
});
setTimeout(() => {
	console.error(`Smoke timeout · ${part}`);
	app.exit(1);
}, 70000).unref();
import(pathToFileURL(path.join(base, "main/index.js")).href).catch((error) => {
	console.error(error);
	// Without a window, `quit` would end as a success.
	app.exit(1);
});
