// Exercise a private copy of the Electron build. Never open the operator's profile or ports.
// Run by Node, it opens a few parts at a time, each with its own profile and ports.
const { spawn } = require("node:child_process");
const PARTS = { telas: [39184, 39555], bloqueio: [39284, 39655], cameras: [39384, 39755], cadastro: [39484, 39855], endereco: [39584, 39955], gravacoes: [39684, 40055], aparelhos: [39784, 40155], flutuante: [39884, 40255], leitura: [39984, 40355], server: [39334, 39705], fora: [39234, 39605], fala: [39739, 40889] };
if (!process.versions.electron) {
	// More than this at once exhausts the memory of a computer in use.
	const AT_ONCE = 3;
	const waiting = Object.keys(PARTS).filter((part) => part !== "fala");
	let failed = false;
	const run = (part) => new Promise((resolve) => {
		const child = spawn(require("electron"), [__filename, part], { stdio: "inherit", env: { ...process.env, SMOKE_NODE: process.execPath } });
		child.once("exit", (code) => {
			failed ||= code !== 0;
			resolve();
		});
	});
	const next = async () => {
		for (let part = waiting.pop(); part; part = waiting.pop()) await run(part);
	};
	Promise.all(Array.from({ length: AT_ONCE }, next))
		.then(() => run("fala")) // A única parte que precisa de uma janela com foco.
		.then(() => process.exit(failed ? 1 : 0));
	return;
}
const part = process.argv.at(-1);
const [API_PORT, RTC_PORT] = PARTS[part];
const { app, BrowserWindow, dialog, globalShortcut, nativeImage, powerMonitor, powerSaveBlocker, screen, shell } = require("electron");
const dgram = require("node:dgram");
const { EventEmitter, once } = require("node:events");
const fs = require("node:fs");
const { syncBuiltinESMExports } = require("node:module");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { WebSocket } = require("ws");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { startCamera } = require("./camera.cjs");
const { startDvr } = require("./dvr.cjs");
const { startOnvif } = require("./onvif.cjs");
const { AFTER_UNLOCK, answerUpdates, definePassword, fill, until, lockByHand, registerCamera, removeCamera, seeVideo, unlockByScreen } = require("./journey.cjs");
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
// The house of the tests is this computer, which WebRTC leaves out.
app.commandLine.appendSwitch("allow-loopback-in-peer-connection");
app.commandLine.appendSwitch("lang", "pt-BR");
if (part === "fala" || part === "fora") app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
// The search never leaves this process: these devices answer instead of the real network.
const devices = new Map();
os.networkInterfaces = () => ({ teste: [{ address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", internal: false }] });
dgram.createSocket = () => {
	const socket = new EventEmitter();
	const later = (run) => setTimeout(run, 20);
	return Object.assign(socket, {
		bind: (...args) =>
			later(() => {
				socket.emit("listening");
				args.at(-1)();
			}),
		address: () => ({ address: "0.0.0.0", family: "IPv4", port: 5353 }),
		addMembership() {},
		setMulticastLoopback() {},
		connect: () => later(() => socket.emit("error", new Error("sem rede"))),
		setMulticastTTL() {},
		setMulticastInterface() {},
		setBroadcast() {},
		close() {},
		send(_data, port, host, ...rest) {
			// The name of the remote access: nobody else in this network has it.
			if (rest[0] === 5353) return later(() => rest.at(-1)(null));
			for (const [address, device] of devices)
				if (device.port === port && (host === address || /^(239|127\.255)\./.test(host)))
					later(() => socket.emit("message", device.answer(address), { address }));
		},
	});
};
syncBuiltinESMExports();
const onvifDevice = (id, name) => ({
	port: 3702,
	answer: (address) =>
		Buffer.from(`<e:EndpointReference><e:Address>urn:uuid:${id}</e:Address></e:EndpointReference><d:Scopes>onvif://www.onvif.org/name/${encodeURIComponent(name)} onvif://www.onvif.org/hardware/T-100</d:Scopes><d:XAddrs>http://${address}/onvif/device_service</d:XAddrs>`),
});
const xmDevice = (name, channels) => ({
	port: 34569,
	answer() {
		const body = Buffer.from(JSON.stringify({ "NetWork.NetCommon": { HostName: name, TCPPort: 34567, ChannelNum: channels } }));
		const head = Buffer.alloc(20);
		head[0] = 255;
		head.writeUInt16LE(1531, 14);
		head.writeUInt32LE(body.length, 16);
		return Buffer.concat([head, body]);
	},
});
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
	if (String(url).includes("/releases/download/")) return release(String(url), options);
	return new Response(null, { status: 302, headers: { location: String(url).replace("/latest", "/tag/v999.0.0") } });
};
// A release with a false installer, sent slowly. It must never be opened.
const installed = path.join(base, "instalado");
fs.mkdirSync(installed);
fs.writeFileSync(path.join(installed, "Uninstall MyLocalCam.exe"), "");
const { getPath } = app;
app.getPath = (name) => (name === "exe" ? path.join(installed, "MyLocalCam.exe") : getPath.call(app, name));
function release(url, { signal }) {
	let timer;
	const body = url.endsWith(".json")
		? "{}"
		: new ReadableStream({
				start(controller) {
					let sent = 0;
					timer = setInterval(() => {
						controller.enqueue(new Uint8Array(1000));
						if (++sent < 40) return;
						clearInterval(timer);
						controller.close();
					}, 50);
					signal.addEventListener("abort", () => {
						clearInterval(timer);
						controller.error(new Error("cancelado"));
					});
				},
			});
	const response = new Response(body, { headers: url.endsWith(".json") ? {} : { "content-length": "40000" } });
	Object.defineProperty(response, "url", { value: "https://release-assets.githubusercontent.com/teste" });
	return response;
}
// Neither the keys nor the taskbar of who uses this computer.
const shortcuts = new Map();
globalShortcut.register = (keys, action) => Boolean(shortcuts.set(keys, action));
globalShortcut.unregister = (keys) => shortcuts.delete(keys);
let taskbar;
app.setJumpList = (list) => {
	taskbar = list?.[0].items.map(({ title }) => title) ?? null;
	return "ok";
};
// The real idle time would lock the session midway when nobody is using the computer.
powerMonitor.getSystemIdleTime = () => 0;

const { start: hold, stop: letGo } = powerSaveBlocker;
const held = new Map();
powerSaveBlocker.start = (type) => {
	const id = hold.call(powerSaveBlocker, type);
	held.set(id, type);
	return id;
};
powerSaveBlocker.stop = (id) => {
	held.delete(id);
	return letGo.call(powerSaveBlocker, id);
};
const holding = () => held.size > 0;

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
	const button = (label) => `[...document.querySelectorAll("button")].some(b => !b.disabled && b.textContent.trim() === "${label}")`;
	await until(run, `/Sem sinal/i.test(document.body.innerText) && ${button("Verificar agora")}`, "Abrir a tela não verificou as câmeras");
	// Back again, the recent answer is enough.
	await click(run, "Ao vivo");
	await run("window.checking = 0; new MutationObserver(() => { if (document.body.innerText.includes('Não verificada')) window.checking++ }).observe(document.body, { childList: true, subtree: true, characterData: true })");
	await click(run, "Câmeras");
	assert.match(await text(), /Sem sinal/i, "Reabrir perdeu o resultado");
	assert.equal(await run("window.checking"), 0, "Reabrir verificou de novo");
	await click(run, "Verificar agora");
	await until(run, `/Sem sinal/i.test(document.body.innerText) && ${button("Verificar agora")}`, "Verificar agora não terminou");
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

async function checkSearch(run) {
	await click(run, "Câmeras");
	await click(run, "Buscar câmeras");
	await until(run, 'document.body.innerText.includes("Nenhum aparelho respondeu")', "Sem resultado, o app não diz o que conferir");
	const known = await run(`myLocalCam.cameras.create({ name: "Já cadastrada", xaddrs: "", username: "", password: "",
		lowQualityUrl: "rtsp://127.0.0.7:9/sd", highQualityUrl: "" }).then(result => result.id)`);
	devices.set("127.0.0.7", onvifDevice("conhecida", "Portão Frente")).set("127.0.0.8", xmDevice("Loja", 4));
	const item = (text) => `[...document.querySelectorAll("[aria-label='Aparelhos encontrados'] button")].find(b => b.innerText.includes(${JSON.stringify(text)}))`;
	await click(run, "Buscar câmeras");
	await until(run, `Boolean(${item("Loja")})`, "O aparelho XMEye não apareceu");
	assert.match(await run(`${item("Portão Frente")}.innerText`), /ONVIF · T-100 · 127\.0\.0\.7[\s\S]*Cadastrada: Já cadastrada/);
	assert.match(await run(`${item("Loja")}.innerText`), /XMEye · 4 canais · 127\.0\.0\.8/);
	await run(`${item("Portão Frente")}.click()`);
	await until(run, 'document.querySelector("#camera-xaddrs").value === "http://127.0.0.7/onvif/device_service"', "O endereço não foi para o formulário");
	assert.equal(await run('document.querySelector("#camera-name").value'), "Portão Frente");
	await click(run, "Buscar câmeras");
	await until(run, `Boolean(${item("Loja")})`, "A segunda busca não trouxe o aparelho");
	await run(`${item("Loja")}.click()`);
	await click(run, "Descartar");
	await until(run, 'Boolean(document.querySelector("#dvr-address"))', "O XMEye não abriu o cadastro de DVR");
	assert.deepEqual(await run('["address", "count", "name"].map(f => document.querySelector("#dvr-" + f).value)'), ["xm://127.0.0.8:34567/:0", "4", "Loja"]);
	await run('document.querySelector("[aria-label=\\"Fechar DVR\\"]").click()');
	devices.clear();
	await run(`myLocalCam.cameras.remove(${JSON.stringify(known)})`);
	await wait(200);
	await click(run, "Ao vivo");
	if (await asking(run)) await click(run, "Descartar");
}

async function checkOrder(run) {
	const ids = await run(`(async () => {
		const ids = []
		for (let i = 1; i <= 9; i++) ids.push((await myLocalCam.cameras.create({ name: "Câmera " + i, xaddrs: "", username: "", password: "",
			lowQualityUrl: "rtsp://127.0.0.1:9/" + i, highQualityUrl: "" })).id)
		return ids
	})()`);
	await click(run, "Câmeras");
	const names = () => run('[...document.querySelectorAll("aside li button")].map(b => b.innerText.split("\\n")[0])');
	const stored = () => run("myLocalCam.cameras.list().then(list => list.map(c => c.name.at(-1)).join(''))");
	await until(run, 'document.querySelectorAll("aside li button").length === 9', "A lista não mostra as nove câmeras");
	const press = async (id, key) => {
		await run(`{
			const item = document.querySelector('[data-camera="${ids[id]}"]')
			item.focus()
			item.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", altKey: true, bubbles: true, cancelable: true }))
		}`);
		await wait(150);
	};
	await press(0, "ArrowDown");
	await press(0, "ArrowDown");
	assert.equal(await stored(), "231456789");
	assert.equal(await run(`document.activeElement.dataset.camera === ${JSON.stringify(ids[0])}`), true, "O foco não acompanhou a câmera");
	assert.match(await run(`document.querySelector('[data-camera="${ids[0]}"]').innerText`), /canal 03/i);
	await run(`{
		const [from, to] = [8, 0].map(i => document.querySelectorAll("aside li")[i])
		const dataTransfer = new DataTransfer()
		const send = (node, type) => node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
		send(from, "dragstart")
		setTimeout(() => { send(to, "dragover"); send(to, "drop"); send(from, "dragend") }, 100)
	}`);
	await wait(400);
	assert.equal(await stored(), "923145678", "Arrastar não mudou a ordem");
	await fill(run, "#camera-search", "camera 4");
	assert.deepEqual(await names(), ["Câmera 4"], "A busca não filtrou");
	assert.match(await run('document.querySelector("aside li button").innerText'), /canal 05/i, "A busca mudou o número do canal");
	await run(`(async () => { for (const id of ${JSON.stringify(ids)}) await myLocalCam.cameras.remove(id); })()`);
	await wait(300);
	await click(run, "Ao vivo");
}

async function checkPanel(run) {
	const saved = () => run("myLocalCam.settings.getPreferences().then(({ panel, reopenMonitors }) => ({ ...panel, reopenMonitors }))");
	const off = { fullscreen: false, layoutId: null, keepAwake: false, sleepFrom: null, sleepTo: null, reopenMonitors: false };
	assert.deepEqual(await saved(), off, "O modo painel vem desligado");
	await click(run, "Configurações");
	const flip = async (label) => {
		await run(`document.querySelector('[role=switch][aria-label="${label}"]').click()`);
		await wait(200);
	};
	await flip("Manter a tela ligada");
	assert.equal(holding(), false, "Só Ao vivo segura a tela");
	await click(run, "Ao vivo");
	await wait(200);
	assert.equal(holding(), true, "A tela pode apagar com Ao vivo aberto");
	await click(run, "Configurações");
	await wait(200);
	assert.equal(holding(), false, "Fora de Ao vivo, a tela continua presa");
	await flip("Deixar apagar à noite");
	assert.deepEqual(await saved(), { ...off, keepAwake: true, sleepFrom: "23:00", sleepTo: "06:00" });
	await flip("Manter a tela ligada");
	await click(run, "Ao vivo");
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
	await click(run, "Baixar e instalar");
	await until(run, "/Baixando… [1-9]\\d?%/.test(document.body.innerText)", "O download não mostra o andamento");
	await click(run, "Cancelar");
	const folder = path.join(base, "atualizacao");
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Baixar e instalar")`, "Cancelar não voltou ao início");
	assert.equal(fs.existsSync(folder), false, "O download cancelado ficou no disco");
	await click(run, "Baixar e instalar");
	await until(run, 'document.body.innerText.includes("Não foi possível confirmar a origem do instalador")', "Um instalador sem origem foi aceito", 15_000);
	assert.equal(fs.existsSync(folder), false, "O instalador recusado ficou no disco");
	assert.equal(await run("myLocalCam.updates.install().then(() => true, () => false)"), false);
	await click(run, "Agora não");
	assert.doesNotMatch(await text(), /999/);
	await click(run, "Câmeras");
	await click(run, "Configurações");
	await click(run, "Ao vivo");
	assert.doesNotMatch(await text(), /999/, "O aviso dispensado voltou");
}
/** The copies need a password, warn when the folder is gone and never bring it back by themselves. */
async function checkCopies(run) {
	const folder = path.join(base, "copias");
	fs.mkdirSync(folder);
	dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
	await click(run, "Configurações");
	await until(run, `Boolean(document.querySelector('[aria-label="Senha das cópias"]'))`, "Sem o backup automático");
	await fill(run, '[aria-label="Senha das cópias"]', "senha-das-copias");
	await fill(run, '[aria-label="Confirmar senha das cópias"]', "senha-das-copias");
	await click(run, "Escolher pasta e ativar");
	await until(run, 'document.body.innerText.includes("Última cópia:")', "A primeira cópia não foi feita");
	const [file, ...others] = fs.readdirSync(folder);
	assert.match(file, /^mylocalcam-auto-[\da-f]{6}-\d{4}-\d\d-\d\d-\d{6}\.json$/);
	assert.deepEqual(others, []);
	const text = fs.readFileSync(path.join(folder, file), "utf8");
	assert.equal(JSON.parse(text).format, "mylocalcam-protected");
	assert.doesNotMatch(text, /cameras|layouts/, "A cópia está legível");
	assert.doesNotMatch(fs.readFileSync(path.join(base, "mylocalcam.json"), "utf8"), /senha-das-copias/, "A senha das cópias está legível");
	fs.renameSync(folder, `${folder}-fora`);
	await click(run, "Fazer cópia agora");
	await until(run, 'document.body.innerText.includes("A pasta do backup não está disponível")', "Não avisou da pasta");
	assert.equal(fs.existsSync(folder), false, "O app recriou a pasta");
	await click(run, "Ao vivo");
	await until(run, 'document.body.innerText.includes("Backup automático: A pasta")', "O aviso não aparece fora dos ajustes");
	await click(run, "Abrir Ajustes");
	await click(run, "Desligar");
	await until(run, `Boolean(document.querySelector('[aria-label="Senha das cópias"]'))`, "O backup automático não desligou");
	await click(run, "Ao vivo");
}
async function checkLog(run) {
	const file = path.join(base, "registro", "registro.log");
	let opened;
	shell.openPath = async (folder) => {
		opened = folder;
		return "";
	};
	await run('console.error("falha de teste em rtsp://fulano:segredo@10.9.8.7/ao-vivo")');
	await click(run, "Configurações");
	await click(run, "Abrir pasta");
	assert.equal(opened, path.dirname(file));
	const text = fs.readFileSync(file, "utf8");
	assert.match(text, /\[interface\] falha de teste em \[endereço\]/);
	assert.doesNotMatch(text, /fulano|segredo|10\.9/);
	await click(run, "Apagar registro");
	await until(run, 'document.body.innerText.includes("Nenhum erro em disco")', "O registro não foi apagado");
	assert.equal(fs.existsSync(file), false);
	await click(run, "Ao vivo");
}
/** What Windows itself was told about the window. */
async function checkCapture(run, win) {
	const choice = () => run("myLocalCam.settings.getPreferences().then(p => [p.captureAnswered, p.captureHideable, p.hideFromCapture])");
	if (process.platform === "linux") return assert.deepEqual(await choice(), [false, false, { main: false, floating: false }]);
	assert.deepEqual(await choice(), [true, true, { main: true, floating: true }]);
	const affinity = () => {
		const read = require("koffi").load("user32.dll").func("int __stdcall GetWindowDisplayAffinity(uintptr_t window, _Out_ uint32_t *affinity)");
		const value = [0];
		assert.ok(read(win.getNativeWindowHandle().readBigUInt64LE(), value));
		return value[0];
	};
	const EXCLUDED = 0x11;
	// Windows only registers it once the window is on screen.
	for (let i = 0; i < 50 && !win.isVisible(); i++) await wait(100);
	assert.equal(affinity(), EXCLUDED, "O Windows não recebeu o pedido para ocultar a janela");
	await click(run, "Configurações");
	await run(`document.querySelector('[aria-label="Ocultar a janela principal"]').click()`);
	await until(run, "myLocalCam.settings.getPreferences().then(p => !p.hideFromCapture.main && p.hideFromCapture.floating)", "As duas opções não são separadas");
	assert.equal(affinity(), 0, "A janela continua oculta");
	await click(run, "Ao vivo");
}
async function checkScreens(run, win) {
	await checkCapture(run, win);
	await checkUpdates(run);
	await checkCopies(run);
	await checkLog(run);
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
async function checkRegistration(run) {
	await checkSearch(run);
	await checkOrder(run);
	await checkPanel(run);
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
/** The form shows what the camera sees before it is saved. */
async function checkTestPicture(run) {
	await click(run, "Câmeras");
	await click(run, "Nova câmera");
	await fill(run, "#camera-low", camera.url);
	await click(run, "Testar conexão");
	await until(run, 'document.querySelector("[data-test-picture] video")?.videoWidth === 320', "O teste não mostrou a imagem", 20_000);
	const text = await run("document.body.innerText");
	assert.match(text, /SD e HD · 320×180 · H\.264/i);
	assert.match(text, /mesma transmissão/);
	await click(run, "Ao vivo");
	await click(run, "Descartar");
}
/** Turned in the expanded view. The picture on screen and the photo turn with it. */
async function checkTurn(run) {
	const folder = path.join(base, "giradas");
	fs.mkdirSync(folder);
	dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
	await run("myLocalCam.photos.chooseFolder()");
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }))`);
	await until(run, 'document.querySelector(".fixed video")?.videoWidth === 320', "A câmera ampliada não abriu", 20_000);
	await click(run, "Girar 90°");
	await until(run, 'myLocalCam.cameras.list().then(([c]) => c.orientation.rotation === 90)', "A posição não foi salva");
	const [box, area] = await run(`["video", ".camera-card"].map(s => {
		const { width, height } = document.querySelector(".fixed " + s).getBoundingClientRect()
		return [Math.round(width), Math.round(height)]
	})`);
	assert.deepEqual(box, area, "O vídeo girado não ocupa a área certa");
	await until(run, 'document.querySelector(".fixed video")?.videoWidth === 320', "Girar derrubou o vídeo");
	await click(run, "Salvar quadro PNG (S)");
	for (let i = 0; i < 25 && !fs.readdirSync(folder).length; i++) await wait(200);
	const [file] = fs.readdirSync(folder);
	const png = fs.readFileSync(path.join(folder, file));
	assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [180, 320], "A foto não acompanhou a posição");
	await run("myLocalCam.cameras.list().then(([c]) => myLocalCam.cameras.setOrientation(c.id, { rotation: 0, mirrored: false }))");
	await run("myLocalCam.photos.forgetFolder()");
	await escape(run);
}
/** The camera had another IP. It only moves after the user agrees, and then the video opens. */
async function checkNewAddress(run) {
	camera = await startCamera();
	const old = camera.url.replace("127.0.0.1", "127.0.0.9");
	devices.set("127.0.0.9", onvifDevice("viajante", "IPC"));
	await registerCamera(run, old);
	await until(run, "myLocalCam.cameras.list().then(([c]) => c.findable)", "O app não aprendeu quem é a câmera");
	devices.clear();
	devices.set("127.0.0.1", onvifDevice("viajante", "IPC"));
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Procurar na rede")`, "Fora do ar, a câmera não oferece a busca", 45_000);
	await click(run, "Procurar na rede");
	const text = () => run("document.body.innerText");
	await until(run, 'document.body.innerText.includes("Trocar endereço")', "A câmera não foi reencontrada");
	assert.match(await text(), /Antigo\s+127\.0\.0\.9\s+Novo\s+127\.0\.0\.1/);
	const address = () => run("myLocalCam.cameras.list().then(([c]) => myLocalCam.cameras.getEditable(c.id)).then(c => c.lowQualityUrl)");
	assert.equal(await address(), old, "O endereço mudou antes da confirmação");
	await click(run, "Trocar endereço");
	await until(run, 'document.body.innerText.includes("Endereço trocado.")', "A troca não terminou");
	assert.equal(await address(), camera.url);
	await click(run, "Ao vivo");
	await seeVideo(run);
	devices.clear();
}
const key = (run, type, name) => run(`document.body.dispatchEvent(new KeyboardEvent("${type}", { key: "${name}", bubbles: true, cancelable: true }))`);
/** Held for longer than the 1.5 s after which the camera would stop alone. */
async function checkXmPtz(run, dvr, save) {
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "PTZ")`, "O botão PTZ não apareceu");
	await click(run, "PTZ");
	await until(run, 'document.body.innerText.includes("Nem toda câmera XMEye gira")', "O PTZ do XMEye não abriu");
	await key(run, "keydown", "ArrowLeft");
	await wait(2300);
	assert.deepEqual(dvr.log.ptz, ["DirectionLeft 65535 4 canal 0"], "Segurar a seta não manteve o movimento");
	await save("ptz.png");
	await key(run, "keyup", "ArrowLeft");
	await wait(400);
	assert.deepEqual(dvr.log.ptz.slice(1), ["DirectionLeft -1 4 canal 0"], "Soltar a seta não parou a câmera");
	assert.equal(await run("Boolean(document.querySelector('.fixed .camera-card'))"), true);
	// A page that hangs stops renewing, and the main process stops the camera.
	await run("myLocalCam.cameras.list().then(([c]) => myLocalCam.cameras.ptz(c.id, { x: 0, y: 1, zoom: 0 }))");
	await wait(1900);
	assert.deepEqual(dvr.log.ptz.slice(2), ["DirectionUp 65535 8 canal 0", "DirectionUp -1 8 canal 0"], "Sem renovação, a câmera não parou");
	await click(run, "PTZ");
}
/** Sends the synthetic microphone through the real embedded go2rtc to a DVR-IP listener. */
async function checkTalkback(run, win) {
	const dvr = await startDvr({ talkback: true });
	camera = dvr;
	await run(`myLocalCam.cameras.create({ name: "Portão", xaddrs: "xm://127.0.0.1:${dvr.port}/:0", username: "admin", password: "segredo", lowQualityUrl: "", highQualityUrl: "" })`);
	await click(run, "Adicionar todas");
	await seeVideo(run);
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }))`);
	const player = 'document.querySelector(".fixed video")';
	await until(run, `${player}?.videoWidth === 320`, "A câmera ampliada não abriu", 20_000);

	const button = (title) => `document.querySelector('[title="${title}"]')`;
	const idle = button("Segure para falar");
	const talking = button("Microfone ligado");
	const capture = (constraints) => `navigator.mediaDevices.getUserMedia(${JSON.stringify(constraints)}).then(stream => {
		stream.getTracks().forEach(track => track.stop());
		return true;
	}, () => false)`;
	const key = (target, type) => run(`${target}.dispatchEvent(new KeyboardEvent("${type}", { key: " ", bubbles: true, cancelable: true }))`);

	await until(run, `Boolean(${idle})`, "O DVR com áudio de retorno não mostrou o botão", 15_000);
	assert.equal(dvr.log.talkPackets, 0, "Houve transmissão de áudio antes de segurar o botão");
	win.focus();
	assert.equal(await run(capture({ audio: true })), false, "Microfone abriu antes de segurar o botão");
	assert.equal(await run(capture({ video: true })), false, "Captura da webcam foi permitida");
	await key(idle, "keydown");
	await until(run, `Boolean(${talking})`, "Microfone não foi ligado", 15_000);
	for (let i = 0; i < 20 && dvr.log.talkPackets === 0; i++) await wait(100);
	assert.ok(dvr.log.talkPackets > 0, "DVR não recebeu áudio");
	assert.equal(await run(capture({ audio: true })), false, "A autorização permitiu uma segunda captura");
	assert.equal(await run(`${player}.volume`), 0, "Som da câmera continuou ligado durante a fala");
	await key(talking, "keyup");
	await until(run, `Boolean(${idle})`, "Microfone ficou ligado após soltar");
	assert.equal(await run(`${player}.volume`), 1, "Som da câmera não voltou");
	await wait(350);
	const packets = dvr.log.talkPackets;
	await wait(350);
	assert.equal(dvr.log.talkPackets, packets, "DVR continuou recebendo áudio após soltar");
	assert.equal(await run(capture({ audio: true })), false, "Microfone continuou disponível");
}

/** A clip saved here, and what the DVR recorded. The DVR is a fake one, on this computer. */
async function checkRecordings(run, win) {
	const two = (value) => String(value).padStart(2, "0");
	const now = new Date();
	const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
	const file = (from, to, kind) => ({ FileName: `/idea0/${from}-${to}[${kind}].h264`, BeginTime: `${today} ${from}`, EndTime: `${today} ${to}` });
	const dvr = await startDvr({ files: [file("10:00:00", "11:00:00", "R"), file("11:00:00", "11:20:00", "M")] });
	camera = dvr;
	const save = (name) => win.webContents.capturePage().then((image) => process.env.SMOKE_FOTOS && fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, name), image.toPNG()));
	await run(`myLocalCam.cameras.create({ name: "Portão", xaddrs: "xm://127.0.0.1:${dvr.port}/:0", username: "admin", password: "segredo", lowQualityUrl: "", highQualityUrl: "" })`);
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Adicionar todas")`, "O layout vazio não oferece as câmeras");
	await click(run, "Adicionar todas");
	await seeVideo(run);
	// Straight from the grid, without opening the camera in HD.
	await run('document.querySelector(".camera-card [title=\'Ver o que o DVR gravou\']").focus()');
	await click(run, "Ver o que o DVR gravou");
	await until(run, "document.querySelectorAll('[data-segment]').length === 2", "As gravações não abriram pela grade");
	assert.equal(await run('Boolean(document.querySelector(".fixed .camera-card"))'), false, "Abrir as gravações ampliou a câmera");
	await save("gravacoes-da-grade.png");
	await escape(run);
	await until(run, "!document.querySelector('section[aria-label^=Gravações]') && !document.querySelector('.fixed .camera-card')", "Esc não volta para a grade");
	assert.equal(await run("document.activeElement?.title"), "Ver o que o DVR gravou", "O foco não voltou ao botão");
	await seeVideo(run);
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }))`);
	await until(run, 'document.querySelector(".fixed video")?.videoWidth === 320', "A câmera ampliada não abriu", 20_000);

	await checkXmPtz(run, dvr, save);
	const folder = path.join(base, "trechos");
	fs.mkdirSync(folder);
	dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
	const logins = dvr.log.logins;
	await click(run, "Gravar trecho (G)");
	await until(run, 'document.body.innerText.includes("Gravando 0:02 / 5:00")', "O trecho não começou", 15_000);
	await save("trecho.png");
	assert.equal(dvr.log.logins, logins, "Gravar abriu outra conexão com a câmera");
	await click(run, "Terminar o trecho (G)");
	await until(run, 'document.body.innerText.includes("Trecho de 0:0")', "O fim do trecho não foi avisado");
	const [clip] = fs.readdirSync(folder);
	assert.match(clip, /^Portão \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.mp4$/);
	const played = await run(`(async () => {
		const bytes = Uint8Array.from(atob(${JSON.stringify(fs.readFileSync(path.join(folder, clip)).toString("base64"))}), (c) => c.charCodeAt(0))
		const video = document.createElement("video")
		const once = (name) => new Promise((resolve, reject) => { video.addEventListener(name, resolve, { once: true }); video.addEventListener("error", () => reject(Error(video.error.message)), { once: true }) })
		video.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }))
		await once("loadeddata")
		video.currentTime = video.duration / 2
		await once("seeked")
		return [video.videoWidth, video.duration, video.currentTime]
	})()`);
	assert.equal(played[0], 320);
	assert.ok(played[1] > 1 && played[1] < 10, `Duração do trecho: ${played[1]}`);
	assert.ok(Math.abs(played[2] - played[1] / 2) < 0.2, "O trecho não deixa avançar");

	await click(run, "Ver o que o DVR gravou");
	await until(run, "document.querySelectorAll('[data-segment]').length === 2", "As gravações do dia não apareceram");
	const at = () => run("document.querySelector('[data-recording-at]').textContent");
	const seconds = (text) => text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
	const go = async (time) => {
		await fill(run, "#recording-time", time);
		await click(run, "Ir");
	};
	await go("10:30:00");
	const recorded = "document.querySelector('section[aria-label=\"Gravações de Portão\"] video')";
	await until(run, `${recorded}?.videoWidth === 320`, "A gravação não abriu", 25_000);
	await run(`${recorded}.dataset.first = "1"`);
	await until(run, "document.querySelector('[data-recording-at]').textContent > '10:30:02'", "O horário não anda");
	assert.equal(await run(`${recorded}.dataset.first`), "1", "O vídeo da gravação foi reaberto sozinho");
	await save("gravacoes.png");
	assert.equal(dvr.log.plays[0].StartTime, `${today} 10:30:00`);
	// The video has no size for a moment while it changes from MSE to WebRTC: pausing right then keeps the picture too.
	await until(run, `${recorded}.srcObject && ${recorded}.videoWidth === 320`, "A gravação não passou para WebRTC", 15_000);
	await run(`(() => {
		const video = ${recorded};
		const stream = video.srcObject;
		video.srcObject = null;
		document.querySelector('[title="Pausar"]').click();
		setTimeout(() => { video.srcObject = stream; void video.play().catch(() => {}); }, 60);
	})()`);
	await until(run, `Boolean(document.querySelector('[title="Continuar"]'))`, "Pausar não parou");
	await wait(700);
	const paused = await at();
	await wait(1200);
	assert.equal(await at(), paused, "Pausar não parou");
	assert.equal(await run("document.querySelector('section canvas').hidden"), false, "A imagem sumiu na pausa");
	await click(run, "Continuar");
	await until(run, `document.querySelector('[data-recording-at]').textContent > ${JSON.stringify(paused)}`, "Não continuou de onde parou", 15_000);
	assert.ok(seconds(await at()) - seconds(paused) < 20);
	// The timeline keeps the right time when it is closer, and dragging it does not choose another one.
	const ruler = "document.querySelector('[role=slider][aria-label=\"Horário\"]')";
	await go("10:30:00");
	await until(run, "document.querySelector('[data-recording-at]').textContent.startsWith('10:30:0')", "Não foi para as 10:30");
	await click(run, "Aproximar");
	await click(run, "Aproximar");
	const box = await run(`(({ left, top, width, height }) => ({ left, top, width, height }))(${ruler}.getBoundingClientRect())`);
	const middle = Math.round(box.top + box.height / 2);
	const mouse = (type, x, more) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: middle, button: "left", clickCount: 1, ...more });
	const pointed = () => run("document.querySelector('[data-pointer]')?.textContent.slice(0, 8)");
	const needle = () => run("document.querySelector('[data-needle]').getBoundingClientRect().left");
	const start = await needle();
	mouse("mouseMove", start + 30);
	await until(run, "Boolean(document.querySelector('[data-pointer]'))", "O horário não aparece ao passar o mouse");
	const wanted = await pointed();
	mouse("mouseDown", start + 30);
	mouse("mouseUp", start + 30);
	await until(run, `document.querySelector('[data-recording-at]').textContent >= ${JSON.stringify(wanted)}`, "O clique não foi para o horário mostrado", 15_000);
	assert.ok(seconds(await at()) - seconds(wanted) < 5, "O clique foi para outro horário");
	await save("gravacoes-perto.png");
	const [position, placed] = [await at(), await needle()];
	mouse("mouseDown", box.left + box.width / 2);
	for (const step of [10, 40, 80]) mouse("mouseMove", box.left + box.width / 2 + step, { modifiers: ["leftButtonDown"] });
	mouse("mouseUp", box.left + box.width / 2 + 80);
	await wait(400);
	assert.ok((await needle()) - placed > 50, "Arrastar não moveu a linha do tempo");
	assert.ok(Math.abs(seconds(await at()) - seconds(position)) < 5, "Arrastar mudou o horário do vídeo");
	// Before the first recording, it goes to where there is one.
	await go("08:00:00");
	await until(run, "document.querySelector('[data-recording-at]').textContent.startsWith('10:00:0')", "Não foi para a primeira gravação");
	await go("23:00:00");
	await until(run, 'document.body.innerText.includes("Não há gravação depois desse horário")', "Sem aviso depois da última gravação");
	await click(run, "Dia anterior");
	await until(run, 'document.body.innerText.includes("Nenhuma gravação neste dia.")', "O dia vazio não avisa");
	await escape(run);
	await until(run, "!document.querySelector('section[aria-label^=Gravações]') && Boolean(document.querySelector('.fixed .camera-card'))", "Esc não volta para a câmera");
	const names = Object.keys(await (await realFetch(`http://127.0.0.1:${API_PORT}/api/streams`)).json());
	assert.equal(names.some((name) => name.startsWith("extra_")), false, "A gravação continua no go2rtc");
	assert.equal(dvr.log.refused, 0);
	await escape(run);
}
/** Positions kept in a PTZ camera, and a device of the network that keeps the computer on. */
async function checkDevices(run, win) {
	const video = await startCamera();
	const onvif = await startOnvif({ url: video.url, positions: [["1", "Portão"], ["2", "Rua & praça"]] });
	camera = { url: video.url, stop: () => [video, onvif].forEach((device) => device.stop()) };
	const { state, id } = await run(`myLocalCam.cameras.create({ name: "Quintal", xaddrs: ${JSON.stringify(onvif.xaddrs)}, username: "", password: "", lowQualityUrl: "", highQualityUrl: "" })`);
	assert.equal(state, "saved");
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Adicionar todas")`, "O layout vazio não oferece as câmeras");
	await click(run, "Adicionar todas");
	await seeVideo(run);
	const has = (label) => `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === ${JSON.stringify(label)})`;
	await click(run, "PTZ");
	await until(run, has("Posições"), "As posições não apareceram");
	await click(run, "Posições");
	await click(run, "Rua & praça");
	for (let i = 0; i < 25 && !onvif.log.length; i++) await wait(100);
	await click(run, "Posição inicial");
	for (let i = 0; i < 25 && onvif.log.length < 2; i++) await wait(100);
	assert.deepEqual(onvif.log, ["ir 2", "ir início"]);
	await wait(300);
	if (process.env.SMOKE_FOTOS) fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, "posicoes.png"), (await win.webContents.capturePage()).toPNG());
	await fill(run, "[aria-label='Nome da posição']", "Casa <1>");
	await click(run, "Salvar");
	await until(run, has("Casa <1>"), "A posição nova não entrou na lista");
	await fill(run, "[aria-label='Nome da posição']", "portão");
	await click(run, "Salvar");
	await until(run, has("Substituir"), "O app não avisou antes de substituir");
	assert.deepEqual(onvif.log.slice(2), ["salvar novo Casa <1>"], "Substituiu sem perguntar");
	await click(run, "Substituir");
	await until(run, `!${has("Substituir")}`, "A substituição não terminou");
	assert.equal(onvif.log.at(-1), "salvar 1 portão");
	// Holding the button renews the movement; the camera has its own limit of 1.5 s.
	await until(run, `Boolean(document.querySelector('[aria-label="Esquerda"]'))`, "Sem as setas");
	const moves = () => onvif.log.filter((entry) => entry === "mover").length;
	await run(`document.querySelector('[aria-label="Esquerda"]').dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }))`);
	await wait(1700);
	assert.ok(moves() >= 3, `Segurar renovou só ${moves()} vezes`);
	await run(`document.querySelector('[aria-label="Esquerda"]').dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true }))`);
	const total = moves();
	await wait(1200);
	assert.equal(moves(), total, "O movimento continuou depois de soltar");
	await click(run, "PTZ");

	const kinds = () => [...held.values()];
	// Only this computer reaches the server, so the firewall has nothing to ask.
	const { listen } = net.Server.prototype;
	net.Server.prototype.listen = function (port, host, ...rest) {
		return listen.call(this, host === "0.0.0.0" ? 0 : port, host === "0.0.0.0" ? "127.0.0.1" : host, ...rest);
	};
	powerMonitor.isOnBatteryPower = () => false;
	const remote = await run(`myLocalCam.remote.update({ enabled: true, cameraIds: [${JSON.stringify(id)}] })`);
	net.Server.prototype.listen = listen;
	assert.equal(remote.keepAwake, "plugged");
	await run("myLocalCam.remote.pair()");
	const code = await run("myLocalCam.remote.state().then(s => s.pairing.code)");
	const origin = `http://127.0.0.1:${remote.port}`;
	const paired = await realFetch(`${origin}/api/pair`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code }) });
	assert.equal(paired.status, 204);
	const cookie = paired.headers.getSetCookie()[0].split(";")[0];
	await wait(2300);
	assert.deepEqual(kinds(), [], "O computador ficou preso sem ninguém assistindo");
	const viewer = new WebSocket(`${origin.replace("http", "ws")}/ws?camera=${encodeURIComponent(id)}`, { headers: { origin, cookie } });
	await once(viewer, "open");
	await wait(2300);
	assert.deepEqual(kinds(), ["prevent-app-suspension"], "O computador pode suspender com alguém assistindo");
	// Who is watching, one click away.
	const notice = 'document.querySelector("aside [title=\'Ver quem está assistindo\']")';
	const names = 'document.querySelector("[aria-label=\'Aparelhos assistindo agora\']")';
	await until(run, `${notice}?.innerText.includes("1 aparelho assistindo")`, "O aviso de quem assiste não apareceu");
	await run(`${notice}.click()`);
	const [{ name: device }] = await run("myLocalCam.remote.state().then(s => s.devices)");
	await until(run, `${names}?.innerText.includes(${JSON.stringify(device)})`, "A lista não mostra o aparelho");
	if (process.env.SMOKE_FOTOS) fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, "assistindo.png"), (await win.webContents.capturePage()).toPNG());
	await escape(run);
	assert.equal(await run(`Boolean(${names})`), false, "Esc não fechou a lista");
	assert.equal(await run(`document.activeElement === ${notice}`), true, "O foco não voltou ao aviso");
	await run(`${notice}.click()`);
	await until(run, `Boolean(${names})`, "A lista não abriu de novo");
	await run('document.querySelector("main").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))');
	await until(run, `!${names}`, "O clique fora não fechou a lista");
	await run(`${notice}.click()`);
	powerMonitor.isOnBatteryPower = () => true;
	await wait(2300);
	assert.deepEqual(kinds(), [], "Na bateria, o padrão é deixar suspender");
	await click(run, "Configurações");
	await run(`{
		const select = document.querySelector("#remote-keep-awake")
		select.value = "always"
		select.dispatchEvent(new Event("change", { bubbles: true }))
	}`);
	await wait(2300);
	assert.deepEqual(kinds(), ["prevent-app-suspension"], "Sempre não vale na bateria");
	viewer.terminate();
	await wait(2300);
	assert.deepEqual(kinds(), [], "O último aparelho saiu e o computador continua preso");
	assert.equal(await run(`Boolean(${names} || ${notice})`), false, "A lista continua sem ninguém assistindo");
	await checkRemotePage(run, origin, id, win);
	await run("myLocalCam.remote.update({ enabled: false })");
	await click(run, "Ao vivo");
}
/** The page a phone or a TV opens, in a browser of its own, and what the computer decides for each device. */
async function checkRemotePage(run, origin, id, main) {
	const save = async (window, name) =>
		process.env.SMOKE_FOTOS && fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, name), (await window.webContents.capturePage()).toPNG());
	const other = (await run(`myLocalCam.cameras.create({ name: "Cofre", xaddrs: "", username: "", password: "", lowQualityUrl: ${JSON.stringify(camera.url)}, highQualityUrl: "" })`)).id;
	await run(`(async () => {
		const tile = (cameraId, x) => ({ id: cameraId, cameraId, x, y: 0, width: 6, height: 4 })
		const layout = await myLocalCam.layouts.create({ name: "Só o cofre" })
		await myLocalCam.layouts.update({ ...layout, tiles: [tile("${other}", 0)] })
		const both = await myLocalCam.layouts.create({ name: "Os dois" })
		await myLocalCam.layouts.update({ ...both, tiles: [tile("${other}", 0), tile("${id}", 6)] })
		await myLocalCam.remote.update({ cameraIds: ["${id}", "${other}"] })
		await myLocalCam.remote.pair()
	})()`);
	// The page's own clipboard stands in for the one of whoever runs the test.
	await run("navigator.clipboard.writeText = async (text) => { window.copiedLink = text }; 0");
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Copiar link")`, "Sem o botão de copiar o link");
	await click(run, "Copiar link");
	await until(run, `document.body.innerText.includes("Link copiado")`, "O app não confirmou a cópia do link");
	await run(`[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Copiar link").scrollIntoView({ block: "center" })`);
	await wait(300);
	await save(main, "remoto-link.png");
	const link = new URL(await run("window.copiedLink"));
	assert.equal(link.hash, `#${await run("myLocalCam.remote.state().then(s => s.pairing.code)")}`, "O link copiado não leva o código");
	assert.equal(link.port, new URL(origin).port);
	assert.match(link.hostname, /^mylocalcam-[0-9a-f]{12}\.local$/, "O link não usa o endereço com nome");
	const window = new BrowserWindow({ x: -6000, y: 1000, width: 1000, height: 600, show: false, webPreferences: { partition: "aparelho" } });
	window.showInactive();
	const page = (text) => window.webContents.executeJavaScript(text);
	await window.loadURL(`${origin}/${link.hash}`);
	const names = `[...document.querySelectorAll(".name")].map(n => n.textContent).join()`;
	const press = (name) => page(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "${name}", bubbles: true, cancelable: true }))`);
	const push = (label) => page(`document.querySelector('button[aria-label="${label}"]').click()`);
	await until(page, `${names} === "Quintal,Cofre"`, "A página não mostra as câmeras liberadas");
	const devices = () => run("myLocalCam.remote.state().then(s => s.devices.length)");
	const linked = await devices();
	await window.loadURL("about:blank");
	await window.loadURL(`${origin}/${link.hash}`);
	await until(page, `${names} === "Quintal,Cofre"`, "O link usado não abre mais no aparelho já conectado");
	assert.equal(await devices(), linked, "O link usado conectou outro aparelho");
	await until(page, `[...document.querySelectorAll("video")].every(v => v.videoWidth === 320)`, "Sem vídeo na página", 20_000);
	for (let i = 0; i < 4 && !(await page('document.querySelector(".bar button").textContent === "Os dois"')); i++) await push("Trocar de layout");
	assert.equal(await page(names), "Cofre,Quintal", "O layout não mantém a ordem");
	const [left, right] = await page(`[...document.querySelectorAll(".wall .camera")].map(c => { const b = c.getBoundingClientRect(); return [b.x, b.y, b.width, b.bottom].map(Math.round) })`);
	assert.ok(right[0] > left[0] + left[2] - 1 && left[1] === right[1] && left[3] <= 600, "O layout não cabe lado a lado");
	await until(page, `[...document.querySelectorAll("video")].every(v => v.videoWidth === 320)`, "Sem vídeo no layout", 20_000);
	await save(window, "remoto-layout.png");
	// The others stay connected behind the camera on screen, so going back opens nothing again.
	await page(`window.before = [...document.querySelectorAll(".wall remote-camera")].map(v => [v, v.ws]); 0`);
	const same = `[...document.querySelectorAll(".wall remote-camera")].every((v, i) => v === window.before[i][0] && v.ws === window.before[i][1] && v.ws.readyState === 1)`;
	await push("Ampliar Quintal");
	assert.equal(await page(`document.querySelectorAll("#view remote-camera").length`), 1);
	await press("ArrowRight");
	assert.equal(await page(`document.querySelector(".single remote-camera") === window.before[0][0]`), true, "A câmera do lado abriu de novo");
	await page("history.back()");
	await until(page, `${names} === "Cofre,Quintal"`, "Voltar não levou à grade");
	assert.equal(await page(same), true, "Voltar para a grade abriu as câmeras de novo");
	assert.equal(await page(`document.querySelectorAll("remote-camera").length`), 2, "Sobrou vídeo fora da tela");
	const position = `[...document.querySelectorAll(".wall video")].map(v => v.currentTime)`;
	const earlier = await page(position);
	await wait(1000);
	assert.ok((await page(position)).every((time, index) => time > earlier[index]), "Um vídeo parou ao voltar para a grade");
	await push("Ampliar Quintal");
	await press("ArrowRight");
	assert.equal(await page(names), "Cofre", "A seta não foi para a próxima câmera");
	await press("ArrowLeft");
	assert.equal(await page(names), "Quintal");
	const finger = (type, id, x, y) => page(`document.querySelector(".single .camera").dispatchEvent(new PointerEvent("${type}", { pointerId: ${id}, clientX: ${x}, clientY: ${y}, bubbles: true, pointerType: "touch" }))`);
	await page("Element.prototype.setPointerCapture = () => {}; 0");
	await finger("pointerdown", 1, 700, 300);
	await finger("pointermove", 1, 500, 305);
	await finger("pointerup", 1, 500, 305);
	assert.equal(await page(names), "Cofre", "Deslizar não trocou de câmera");
	await finger("pointerdown", 1, 400, 300);
	await finger("pointerdown", 2, 600, 300);
	await finger("pointermove", 2, 800, 300);
	const scale = 'new DOMMatrix(getComputedStyle(document.querySelector(".picture")).transform).a';
	assert.equal(await page(scale), 2, "Dois dedos não ampliam");
	await finger("pointerup", 2, 800, 300);
	await finger("pointermove", 1, 100, 300);
	await finger("pointerup", 1, 100, 300);
	assert.equal(await page(names), "Cofre", "Arrastar a imagem ampliada trocou de câmera");
	await until(page, 'document.querySelector("video").videoWidth === 320', "Sem vídeo ampliado", 20_000);
	await save(window, "remoto-zoom.png");
	await press("ArrowRight");
	assert.equal(await page(scale), 1, "O zoom passou para a outra câmera");
	await press("ArrowRight");
	await push("Trocar de câmera sozinho");
	await until(page, `${names} === "Quintal"`, "A rotação não trocou de câmera", 13_000);
	window.setSize(420, 800);
	await wait(300);
	await save(window, "remoto-celular.png");

	// On the computer: a name and only one camera for this device.
	await click(run, "Câmeras");
	await click(run, "Configurações");
	const device = await run("myLocalCam.remote.state().then(s => s.devices.at(-1).name)");
	await run(`document.querySelector('[aria-label="Editar ${device}"]').click()`);
	await fill(run, "[aria-label='Nome do aparelho']", "TV da sala");
	const label = (text) => `[...document.querySelectorAll("li label")].find(l => l.textContent.includes(${JSON.stringify(text)})).querySelector("input")`;
	await run(`${label("Todas as câmeras liberadas")}.click()`);
	await run(`${label("Cofre")}.click()`);
	await run(`${label("Mover e falar")}.click()`);
	await run('document.querySelector("[aria-label=\'Nome do aparelho\']").scrollIntoView({ block: "center" })');
	await wait(300);
	await save(main, "aparelho.png");
	await click(run, "Salvar");
	await until(run, 'document.body.innerText.includes("TV da sala") && document.body.innerText.includes("1 câmera")', "O aparelho não foi alterado");
	await page("history.back()");
	await until(page, `${names} === "Quintal" && document.querySelector(".bar button").textContent === "Os dois"`, "A câmera retirada continua na página");
	assert.doesNotMatch(await page("fetch('/api/state').then(r => r.text())"), /cofre/i, "O aparelho ainda sabe da câmera retirada");
	assert.equal(await page("fetch('/api/state').then(r => r.json()).then(s => s.control)"), true, "O aparelho não pode mover as câmeras");
	assert.match(await run("document.body.innerText"), /move e fala/);
	window.destroy();

	await fill(run, "#remote-name", "!!!");
	await click(run, "Salvar nome");
	await until(run, 'document.body.innerText.includes("Use letras ou números no nome.")', "O app aceitou um nome sem letras");
	const own = `Casa do João ${process.pid}`;
	const host = `mylocalcam-casa-do-joao-${process.pid}.local`;
	await fill(run, "#remote-name", own);
	await until(run, `document.body.innerText.includes("Vai ficar ${host}") && document.body.innerText.includes("terá de se conectar de novo")`, "Sem o aviso antes de trocar o nome");
	await run('document.querySelector("#remote-name").scrollIntoView({ block: "center" })');
	await wait(300);
	await save(main, "remoto-nome.png");
	await click(run, "Salvar nome");
	await until(run, `myLocalCam.remote.state().then(s => s.hostname === ${JSON.stringify(host)})`, "O nome do endereço não mudou");
	await until(run, `document.querySelector("#remote-name").value === "casa-do-joao-${process.pid}"`, "O campo não mostra o nome novo");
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
/** What the panel measures also goes to the report, without the name of the camera. */
async function checkMeasures(run) {
	const file = path.join(base, "diagnostico.json");
	dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
	await click(run, "Diagnóstico e rotação");
	await until(run, String.raw`/[1-9]\d* fps · [\d,]+ Mbps · H\.264 · (WebRTC|MSE)/.test(document.querySelector("dialog[open]").innerText)`, "Sem as medidas do vídeo");
	await run('document.querySelector("dialog[open] label input").click()');
	await click(run, "Salvar relatório");
	// Measuring go2rtc starts a PowerShell, which takes long in a busy computer.
	for (let i = 0; i < 150 && !fs.existsSync(file); i++) await wait(200);
	await wait(200);
	const text = fs.readFileSync(file, "utf8");
	const { streams, log } = JSON.parse(text);
	assert.equal(streams.length, 1);
	assert.equal(streams[0].codec, "H.264");
	assert.ok(streams[0].fps > 0 && Array.isArray(log));
	const [{ id, name }] = await run("myLocalCam.cameras.list()");
	assert.ok(!text.includes(name) && !text.includes(id) && !text.includes("127.0.0.1"), "O relatório identifica a câmera");
	console.log(`medidas: ${JSON.stringify(streams[0])}`);
	await run('document.querySelector("dialog[open]").close()');
}
/** Last one: the camera does not come back. */
async function checkFall(run) {
	const read = "myLocalCam.history.list().then(([camera]) => camera)";
	const before = await run(read);
	assert.ok(before.time.on > 5000 && before.falls.length === 0, `Histórico antes da queda: ${JSON.stringify(before)}`);
	camera.stop();
	await until(run, `${read}.then(({ falls }) => falls.length === 1 && falls[0].to === null)`, "A queda não entrou no histórico", 25_000);
	await click(run, "Configurações");
	await until(run, 'document.body.innerText.includes("1 queda ·")', "A queda não aparece na tela");
	// Leaving Ao vivo closes the video, and only then the fall ends.
	await until(run, `${read}.then(({ falls }) => falls[0].to !== null && !falls[0].recovered)`, "A queda não terminou com o vídeo fechado");
	await click(run, "Apagar histórico");
	await until(run, 'document.body.innerText.includes("Histórico apagado")', "O histórico não foi apagado");
	assert.equal(await run(`${read}.then(({ falls }) => falls.length)`), 0);
	await click(run, "Ao vivo");
}
/** The picture goes from the grid to the whole window and back without a black moment. */
async function checkExpand(run) {
	const expanded = 'document.querySelector(".fixed .camera-card")';
	const showing = (card) => `[...(${card}?.querySelectorAll("video") ?? [])].some(v => v.videoWidth === 320 && v.readyState >= 2)`;
	await run(`{
		window.black = []; window.seen = 0; window.watching = true
		const look = () => {
			if (!window.watching) return
			const card = ${expanded} ?? document.querySelector(".camera-card")
			window.seen++
			if (!card?.querySelector("canvas") && !(${showing("card")})) window.black.push([!!card?.closest(".fixed"), ...[...(card?.querySelectorAll("video") ?? [])].map(v => [v.videoWidth, v.readyState, v.srcObject ? "rtc" : "mse", v.getVideoPlaybackQuality().totalVideoFrames].join(" "))].join(" | "))
			requestAnimationFrame(look)
		}
		look()
	}; 0`);
	const live = (card) => `${card}?.innerText.includes("AO VIVO") && ${card}.querySelectorAll("video").length === 1 && ${showing(card)}`;
	await run(`document.querySelector(".camera-card > button").click()`);
	await until(run, live(expanded), "A câmera ampliada não ficou ao vivo");
	await run(`${expanded}.querySelector("[title='Trocar para SD'], [title='Trocar para HD']").click()`);
	await wait(300);
	await until(run, live(expanded), "A troca de qualidade não terminou");
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
	await until(run, `!${expanded} && ${live('document.querySelector(".camera-card")')}`, "A câmera não voltou para a grade");
	await wait(500);
	const [black, seen] = await run("window.watching = false; [window.black, window.seen]");
	assert.ok(seen > 20, `Poucas leituras da tela: ${seen}`);
	assert.deepEqual(black, [], `A imagem sumiu em ${black.length} de ${seen} leituras`);
	// Reloading by hand must really connect again.
	await run(`{ window.old = document.querySelector(".camera-card video"); document.querySelector(".camera-card [title=Recarregar]").click() }; 0`);
	await until(run, `document.querySelector(".camera-card video") !== window.old && !window.old.isConnected`, "Recarregar manteve a conexão");
	await seeVideo(run);
}
/** The flat view of a fisheye camera: drawn, moved, kept and photographed as it is on screen. */
async function checkFisheye(run, win) {
	const folder = path.join(base, "olho");
	fs.mkdirSync(folder);
	dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
	await run("myLocalCam.photos.chooseFolder()");
	const expanded = async () => {
		await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }))`);
		await until(run, 'document.querySelector(".fixed video")?.videoWidth === 320 && document.querySelector(".fixed .camera-card").innerText.includes("AO VIVO")', "A câmera ampliada não abriu", 20_000);
	};
	const flat = 'document.querySelector(".fixed canvas[aria-label$=\'imagem corrigida\']")';
	const photo = async () => {
		const had = new Set(fs.readdirSync(folder));
		await click(run, "Salvar quadro PNG (S)");
		const fresh = () => fs.readdirSync(folder).find((name) => name.endsWith(".png") && !had.has(name));
		for (let i = 0; i < 25 && !fresh(); i++) await wait(200);
		await wait(200);
		const picture = nativeImage.createFromPath(path.join(folder, fresh()));
		const pixels = picture.toBitmap();
		let light = 0;
		for (let i = 0; i < pixels.length; i += 4) light += pixels[i] + pixels[i + 1] + pixels[i + 2];
		return { ...picture.getSize(), light: light / pixels.length, pixels };
	};
	await expanded();
	assert.equal(await run(`Boolean(${flat})`), false, "A correção não pode vir ligada");
	await click(run, "Corrigir imagem olho de peixe");
	await until(run, `${flat}?.width > 400`, "A vista corrigida não apareceu");
	await click(run, "Ajustar a lente");
	await fill(run, "[data-fisheye-panel] select", "wall");
	if (process.env.SMOKE_FOTOS) fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, "olho-de-peixe.png"), (await win.webContents.capturePage()).toPNG());
	const before = await photo();
	assert.deepEqual([before.width, before.height], await run(`[${flat}.width, ${flat}.height]`), "A foto não é a da vista");
	assert.ok(before.light > 5, "A vista corrigida está preta");
	await run(`{
		const target = document.querySelector(".fixed .camera-card > button")
		target.setPointerCapture = () => {}
		const send = (type, x) => target.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: 300, bubbles: true }))
		send("pointerdown", 500); send("pointermove", 300); send("pointerup", 300)
	}`);
	await wait(200);
	const after = await photo();
	let changed = 0;
	for (let i = 0; i < after.pixels.length; i += 4) if (Math.abs(after.pixels[i] - before.pixels[i]) > 20) changed++;
	assert.ok(changed > after.pixels.length / 4 / 50, "Arrastar não moveu a vista");
	await escape(run);
	await until(run, '!document.querySelector(".fixed .camera-card")', "A câmera não voltou para a grade");
	await expanded();
	await until(run, `${flat}?.width > 400`, "A correção não foi lembrada");
	await click(run, "Corrigir imagem olho de peixe");
	assert.equal(await run(`Boolean(${flat})`), false, "A correção não desligou");
	await run("myLocalCam.photos.forgetFolder()");
	await escape(run);
}
/** The opening waits for the camera, leaves by itself or by a key, and does not come back on a reload. */
async function checkOpening(run, win) {
	const shown = 'document.querySelector(".opening")';
	const reload = async (again) => {
		await run(`${again ? "sessionStorage.clear();" : ""} window.before = true; 0`);
		// The page may not navigate by itself.
		win.webContents.reload();
		await until(run, `!window.before && Boolean(document.querySelector(".camera-card"))`, "A página não voltou", 20_000);
	};
	await reload(true);
	assert.equal(await run(`Boolean(${shown})`), true, "A tela de início não apareceu");
	await until(run, `${shown}?.getAttribute("aria-valuenow") === "1" && ${shown}.querySelector("[data-signal=live]") !== null`, "O anel não acendeu");
	assert.match(await run(`${shown}.innerText`), /1 de 1 câmera/i);
	await until(run, `!${shown}`, "A tela de início não saiu", 8000);
	await seeVideo(run);
	await reload(false);
	assert.equal(await run(`Boolean(${shown})`), false, "Recarregar repetiu a tela de início");
	await reload(true);
	await run(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true, cancelable: true }))`);
	assert.equal(await run(`${shown}.hasAttribute("data-leaving")`), true, "A tecla não pulou a tela de início");
	assert.equal(await run(`Boolean(document.querySelector(".fixed .camera-card"))`), false, "A tecla chegou ao app");
	await until(run, `!${shown}`, "A tela de início não saiu depois da tecla", 3000);
	await seeVideo(run);
}
async function checkCameras(run, win) {
	camera = await startCamera();
	await registerCamera(run, camera.url);
	await seeVideo(run);
	await checkExpand(run);
	await checkOpening(run, win);
	await checkPause(run);
	await checkPhotos(run);
	await checkTestPicture(run);
	await checkTurn(run);
	await checkFisheye(run, win);
	await checkMeasures(run);
	await checkAlerts(run);
	await checkFall(run);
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
/** Four copies of the test camera, from the shortcut to the end of the videos. */
async function checkFloating(run, main) {
	let win;
	// The app keeps the window inside a monitor, and this one is where nobody sees it.
	const { getAllDisplays } = screen;
	const area = { x: -7000, y: 500, width: 1920, height: 1080 };
	screen.getAllDisplays = () => [...getAllDisplays.call(screen), { id: -1, label: "teste", bounds: area, workArea: area, scaleFactor: 1 }];
	app.on("browser-window-created", (_, created) => {
		win = created;
		const show = created.showInactive;
		created.showInactive = () => {
			created.setPosition(-6000, 1000);
			show.call(created);
		};
		created.focus = () => {};
	});
	const names = ["Um", "Dois", "Três", "Quatro"];
	await run(`(async () => { for (const name of ${JSON.stringify(names)}) await myLocalCam.cameras.create({ name, xaddrs: "", username: "", password: "",
		lowQualityUrl: ${JSON.stringify(camera.url)}, highQualityUrl: "" }) })()`);
	await click(run, "Configurações");
	const toggle = () => shortcuts.get("Control+Shift+F8")();
	const next = () => shortcuts.get("Control+Shift+F9")();
	const page = (code) => win.webContents.executeJavaScript(code);
	const shown = "[...document.querySelectorAll('[data-floating-camera] .camera-label')].map(n => n.textContent).join()";
	const playing = (count) => `document.querySelectorAll("video").length === ${count} && [...document.querySelectorAll("video")].every(v => v.videoWidth === 320)`;
	const consumers = async () =>
		Object.values(await (await realFetch(`http://127.0.0.1:${API_PORT}/api/streams`)).json()).reduce((total, { consumers }) => total + (consumers?.length ?? 0), 0);
	await run(`document.querySelector('[role=switch][aria-label="Ativar câmera flutuante"]').click()`);
	await until(run, "Boolean(document.querySelector('#floating-together'))", "Os ajustes da flutuante não abriram");
	const usage = async (count) => {
		app.getAppMetrics();
		await wait(4000);
		const metrics = app.getAppMetrics();
		console.log(`flutuante com ${count}: ${metrics.reduce((s, p) => s + p.cpu.percentCPUUsage, 0).toFixed(1)}% CPU, ${Math.round(metrics.reduce((s, p) => s + p.memory.workingSetSize, 0) / 1024)} MB`);
	};
	toggle();
	await until(page, `${playing(1)} && ${shown} === "Um"`, "A flutuante não mostrou vídeo", 25_000);
	await usage(1);
	await fill(run, "#floating-together", "4");
	await until(page, `${playing(4)} && ${shown} === "Um,Dois,Três,Quatro"`, "As quatro câmeras não apareceram", 25_000);
	const boxes = await page(`[...document.querySelectorAll("[data-floating-camera]")].map(c => { const b = c.getBoundingClientRect(); return [b.width, b.height].map(Math.round) })`);
	assert.ok(boxes.every(([w, h]) => Math.abs(w - 192) <= 1 && Math.abs(h - 108) <= 1), `Quadros: ${boxes}`);
	await usage(4);
	if (process.env.SMOKE_FOTOS) fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, "flutuante.png"), (await win.webContents.capturePage()).toPNG());
	if (process.platform !== "linux") {
		await fill(run, "#floating-opacity", "60");
		assert.ok(Math.abs(win.getOpacity() - 0.6) < 0.01, "A janela não ficou transparente");
	}
	await fill(run, "#floating-together", "2");
	await until(page, `${shown} === "Um,Dois"`, "O grupo não diminuiu");
	next();
	await until(page, `${shown} === "Três,Quatro" && ${playing(2)}`, "O atalho não passou para o próximo grupo", 25_000);
	const box = `[...[...document.querySelectorAll("fieldset")].find(f => f.innerText.includes("Câmeras que aparecem")).querySelectorAll("label")].find(l => l.textContent === "Quatro").querySelector("input")`;
	await run(`${box}.click()`);
	await until(page, `${shown} === "Três"`, "A câmera desmarcada continua");
	await fill(run, "#floating-rotation", "5");
	await until(page, `${shown} === "Um,Dois"`, "Não trocou sozinha", 7000);
	await fill(run, "#floating-rotation", "0");

	await run("myLocalCam.floating.adjust(true)");
	await until(page, `document.body.innerText.includes("Shift + setas")`, "O ajuste não começou");
	const before = win.getBounds();
	const press = (key, shiftKey) => page(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", shiftKey: ${shiftKey}, cancelable: true }))`).then(() => wait(300));
	await press("ArrowDown", false);
	await press("ArrowRight", true);
	const after = win.getBounds();
	assert.ok(Math.abs(after.y - before.y - 16) <= 2 && Math.abs(after.width - before.width - 16) <= 2, `As setas não ajustam a janela: ${JSON.stringify([before, after])}`);
	await run("myLocalCam.floating.adjust(false)");
	toggle();
	// With camera/mic permission off, Chromium obfuscates ICE candidates. go2rtc
	// may retain an interrupted handshake until its WebRTC timeout expires.
	const disconnectDeadline = Date.now() + 40_000;
	while (Date.now() < disconnectDeadline && (await consumers())) await wait(200);
	assert.equal(await consumers(), 0, "Esconder não encerrou os vídeos");
	await checkCommand(run, main);
}
/** What a shortcut or a Stream Deck button does with the app already open. */
async function checkCommand(run, win) {
	const windows = process.platform === "win32";
	const open = (...args) => app.emit("second-instance", {}, [], "", { argv: ["app", ...args] });
	win.focus = () => {};
	win.restore = () => {};
	await run(`(async () => {
		const [first, other] = await myLocalCam.cameras.list()
		const layout = await myLocalCam.layouts.create({ name: "Entrada" })
		await myLocalCam.layouts.update({ ...layout, tiles: [{ id: "t", cameraId: other.id, x: 0, y: 0, width: 6, height: 4 }] })
		await myLocalCam.cameras.setEnabled((await myLocalCam.cameras.list()).at(-1).id, false)
	})()`);
	if (windows) assert.deepEqual(taskbar, ["Layout padrão", "Entrada"], "Os layouts não estão na barra de tarefas");
	const expanded = 'document.querySelector(".fixed .camera-card")?.getAttribute("aria-label") ?? null';
	const layout = "myLocalCam.layouts.getSelected().then(l => l.name)";
	open("--layout", "entrada", "--camera", "um");
	await until(run, `${expanded} === "Um"`, "O comando não ampliou a câmera");
	assert.equal(await run(layout), "Entrada");
	open("--layout=Layout padrão");
	await until(run, `${layout}.then(name => name === "Layout padrão")`, "O comando não trocou de layout");
	await until(run, `${expanded} === null`, "A câmera anterior continuou ampliada");
	open("--layout", "Sítio");
	await until(run, 'document.body.innerText.includes("Não há um layout chamado “Sítio”.")', "Sem aviso do layout que não existe");
	assert.equal(await run(layout), "Layout padrão");
	open("--camera", "quatro");
	await until(run, 'document.body.innerText.includes("A câmera “Quatro” está pausada.")', "Sem aviso da câmera pausada");
	await run("document.documentElement.requestFullscreen = async () => { window.filled = true }; 0");
	open("--tela-cheia");
	await until(run, "window.filled === true", "O comando não pediu a tela cheia");

	await click(run, "Câmeras");
	await click(run, "Nova câmera");
	await fill(run, "#camera-name", "Rascunho");
	open("--layout", "Entrada");
	await until(run, 'document.querySelector("dialog[open]")?.innerText.includes("Descartar")', "O comando descartou uma edição sem perguntar");
	await click(run, "Continuar editando");
	assert.equal(await run(layout), "Layout padrão");
	await click(run, "Ao vivo");
	await click(run, "Descartar");

	await run('myLocalCam.settings.setUnlockPassword("test-only").then(() => myLocalCam.session.lock())');
	if (windows) assert.equal(taskbar, null, "Bloqueado, os nomes continuam na barra de tarefas");
	open("--camera", "Dois");
	await wait(500);
	assert.equal(await run("myLocalCam.session.takeTarget().then(() => true, () => false)"), false, "Bloqueado, o pedido foi entregue");
	await unlockByScreen(run, "test-only");
	await until(run, `${expanded} === "Dois"`, "O pedido se perdeu no desbloqueio");
	if (windows) assert.deepEqual(taskbar, ["Layout padrão", "Entrada"]);
	await run('myLocalCam.settings.setUnlockPassword(null, "test-only")');
}
/** Watches, protects and saves what the server has just recorded. */
async function checkSaved(run, folder, audit) {
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }))`);
	await until(run, 'document.querySelector(".fixed video")?.videoWidth === 320', "A câmera ampliada não abriu", 20_000);
	await click(run, "Ver o que foi gravado");
	await until(run, `document.querySelectorAll("[data-segment]").length > 0`, "A linha do tempo está vazia", 20_000);
	await audit("gravações paradas");
	// A few seconds have to be seen, and the whole day is one click away.
	assert.match(await run('document.querySelector("[data-summary]").textContent'), /^Gravado das \d\d:\d\d.* às \d\d:\d\d/);
	const thickness = () => run('document.querySelector("[data-segment]").getBoundingClientRect().width');
	assert.ok((await thickness()) >= 2.9, "O trecho curto quase não aparece");
	await click(run, "Dia inteiro");
	await until(run, `[...document.querySelectorAll("[role=slider] ~ *, [aria-hidden] span")].some(n => n.textContent === "24h")`, "O dia inteiro não apareceu");
	assert.ok((await thickness()) >= 2.9, "O trecho curto some no dia inteiro");
	await audit("gravações dia inteiro");
	await click(run, "Só o gravado");
	await click(run, "Há 2 minutos");
	const shown = `[...document.querySelectorAll("section video")].find(v => v.style.visibility === "visible")`;
	await until(run, `${shown}?.videoWidth === 320 && ${shown}.currentTime > 0.5`, "A gravação de agora há pouco não abriu", 25_000);
	const at = () => run('document.querySelector("[data-recording-at]").textContent');
	const before = await at();
	await click(run, "Marcar início");
	await until(run, `document.querySelector("[data-recording-at]").textContent > "${before}"`, "O horário da gravação não anda");
	await wait(1500);
	await click(run, "Pausar");
	const paused = await at();
	await wait(700);
	assert.equal(await at(), paused, "Pausar não parou a gravação");
	await click(run, "Marcar fim");
	await click(run, "Proteger trecho");
	await until(run, `Boolean(document.querySelector('[aria-label="Trechos protegidos"] li') && document.querySelector("[data-kept]"))`, "O trecho protegido não apareceu");
	await audit("gravações");
	const had = new Set(fs.readdirSync(folder));
	await click(run, "Salvar no computador");
	await until(run, `/vídeos? salvos? no computador/i.test(document.body.innerText)`, "O fim da cópia não foi avisado", 20_000);
	const saved = fs.readdirSync(folder).filter((name) => !had.has(name));
	assert.ok(saved.length >= 1 && saved.every((name) => /^Renomeada .*\.mp4$/.test(name)), `Arquivos salvos: ${saved}`);
	assert.ok(fs.statSync(path.join(folder, saved[0])).size > 20_000, "O vídeo salvo está vazio");
	await click(run, "Retirar proteção");
	await until(run, `!document.querySelector("[data-kept]")`, "A proteção não saiu");
	// The present is the end, until the user asks for what has been recorded since.
	await click(run, "Continuar");
	await until(run, `document.body.innerText.includes("Você chegou ao momento atual.")`, "O fim da gravação não apareceu", 30_000);
	await wait(10_500);
	await click(run, "Continuar");
	await until(run, `${shown}?.videoWidth === 320 && ${shown}.currentTime > 0.3 && !document.body.innerText.includes("momento atual")`, "O que veio depois não abriu", 20_000);
	// From one file to the next.
	const [first] = await run(`myLocalCam.cameras.list().then(async ([{ id }]) => (await myLocalCam.saved.day(id, document.querySelector("#recording-day").value)).pieces)`);
	const end = new Date(first.to - 3000);
	await fill(run, "#recording-time", [end.getHours(), end.getMinutes(), end.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":"));
	await click(run, "Ir");
	await until(run, `${shown}.dataset.file === "${first.file}" && ${shown}.currentTime > 1`, "A gravação não foi para o horário escolhido");
	await until(run, `${shown}.dataset.file !== "${first.file}" && ${shown}.videoWidth === 320 && ${shown}.currentTime > 0.3`, "A gravação parou entre dois arquivos", 20_000);
	await click(run, "Voltar ao vivo");
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
	await until(run, `!document.querySelector(".fixed video")`, "A câmera ampliada não fechou");
}
/** A phone or a TV, with the page that the server itself delivers. Returns what it found hard to read. */
async function openPhone(run, id) {
	await run(`myLocalCam.remote.update({ enabled: true, cameraIds: [${JSON.stringify(id)}] })`);
	await until(run, "myLocalCam.remote.state().then(s => s.port > 0)", "O acesso pelo servidor não abriu");
	await run("myLocalCam.remote.pair()");
	const { port, pairing } = await run("myLocalCam.remote.state()");
	const window = new BrowserWindow({ x: -6000, y: 1000, width: 420, height: 800, show: false, webPreferences: { partition: "celular" } });
	window.showInactive();
	const page = (text) => window.webContents.executeJavaScript(text);
	const push = (label) => page(`document.querySelector('button[aria-label="${label}"]').click()`);
	const press = (name) => page(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "${name}", bubbles: true, cancelable: true }))`);
	const photo = async (name) => process.env.SMOKE_FOTOS && fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, `celular-${name}.png`), (await window.webContents.capturePage()).toPNG());
	await window.loadURL(`http://127.0.0.1:${port}/#${pairing.code}`);
	await until(page, `document.querySelector("video")?.videoWidth === 320`, "A página do servidor está sem vídeo", 20_000);
	await push("Ampliar Renomeada");
	await push("Ver o que foi gravado");
	await until(page, `document.querySelectorAll(".track span").length > 0`, "A página não mostra o que foi gravado");
	await photo("parado");
	assert.ok((await page(`document.querySelector(".track span").getBoundingClientRect().width`)) >= 2.9, "O trecho curto quase não aparece no celular");
	await push("Dia inteiro");
	await until(page, `[...document.querySelectorAll(".hours span")].at(-1).textContent === "24h"`, "O celular não mostra o dia inteiro");
	await photo("dia inteiro");
	await push("Só o gravado");
	await push("Há 2 minutos");
	const shown = `[...document.querySelectorAll(".replay video")].find(v => v.style.visibility === "visible")`;
	const time = `document.querySelector(".time").textContent`;
	await until(page, `${shown}?.videoWidth === 320 && ${shown}.currentTime > 0.5`, "A gravação não abriu na página", 25_000);
	await wait(500);
	await photo("gravação");
	await push("Pausar");
	const paused = await page(time);
	await push("+10 s");
	await until(page, `${time} > "${paused}"`, "O salto não andou");
	const ahead = await page(time);
	await page(`document.querySelector(".timeline").focus()`);
	await press("ArrowLeft");
	await until(page, `${time} < "${ahead}"`, "A seta não voltou a gravação");
	await press("ArrowDown");
	assert.equal(await page(`document.activeElement.tagName`), "BUTTON", "A seta não sai da linha do tempo");
	window.setSize(960, 540);
	await wait(300);
	await photo("tv");
	assert.deepEqual(await page(`[document.documentElement.scrollWidth <= innerWidth, document.querySelector(".panel").getBoundingClientRect().bottom <= innerHeight]`), [true, true], "A tela de gravações não cabe na TV");
	await push("Voltar ao vivo");
	await until(page, `Boolean(document.querySelector(".single video")) && !document.querySelector(".replay")`, "Voltar não levou à câmera ao vivo");
	return { window, page, push, photo };
}
/** The app and the recording server as they are built, one against the other. */
/** What a phone sees away from home, in a browser of its own. */
async function checkAway(run, server, { speaker, ptz }) {
	const name = "cameras.example.org";
	const internet = await server.openInternet(name);
	const [{ id }] = await run("myLocalCam.cameras.list()");
	const pair = () => run(`myLocalCam.outside.pair([${JSON.stringify(id)}]).then(s => s.pairing.code)`);
	const windows = [];
	async function phone(profile, userAgent, standalone = false) {
		const window = new BrowserWindow({ x: -6000, y: 1000, width: 390, height: 780, show: false, webPreferences: { partition: profile } });
		windows.push(window);
		const { session, debugger: control } = window.webContents;
		session.setCertificateVerifyProc((_, done) => done(0));
		await session.setProxy({ proxyRules: `https=127.0.0.1:${internet.port}` });
		window.webContents.userAgent = userAgent;
		// Before any page there is nobody to answer these.
		await window.loadURL("about:blank");
		control.attach();
		await control.sendCommand("Page.enable");
		// Each one is a phone apart: touching another does not take the focus of this one.
		await control.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
		// Kept so the test can take away the network of the house.
		await control.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: "window.links = []; window.RTCPeerConnection = class extends RTCPeerConnection { constructor(...a) { super(...a); window.links.push(this); } }" });
		if (standalone) {
			await control.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: 'Object.defineProperty(navigator, "standalone", { value: true })' });
		}
		window.showInactive();
		const page = (text) => window.webContents.executeJavaScript(text);
		const photo = async (where) => process.env.SMOKE_FOTOS && fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, `fora-${where}.png`), (await window.webContents.capturePage()).toPNG());
		/** A finger on a control, until `release`. */
		async function hold(selector) {
			const [x, y] = await page(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
			const send = (type) => control.sendCommand("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
			await send("mousePressed");
			return () => send("mouseReleased");
		}
		return { window, page, photo, hold, push: (text) => page(`[...document.querySelectorAll("button")].find(b => b.textContent === ${JSON.stringify(text)}).click()`), says: (text, time) => until(page, `document.body.innerText.includes(${JSON.stringify(text)})`, `O celular não mostra: ${text}`, time) };
	}
	const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
	const ANDROID = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
	const playing = `[...document.querySelectorAll("video")].some(v => v.videoWidth === 320 && v.currentTime > 0.5 && !v.paused)`;
	try {
		const code = await pair();
		// The link opens in the browser, which must not spend the code.
		const safari = await phone("fora-safari", IPHONE);
		await safari.window.loadURL(`https://${name}/#${code}`);
		await safari.says("Instale o app neste aparelho");
		await safari.says(`${code.slice(0, 4)}-${code.slice(4)}`);
		await wait(5500);
		await safari.photo("instalar");
		assert.equal(await run("myLocalCam.outside.state().then(s => s.pairing?.code)"), code, "O navegador do iPhone gastou o código");
		const installed = await phone("fora-app", IPHONE, true);
		await installed.window.loadURL(`https://${name}/`);
		await installed.says("O código é criado em casa");
		const type = (text) => installed.page(`document.querySelector("input").value = ${JSON.stringify(text)}; document.querySelector("form").requestSubmit()`);
		await type("aaaa-aaaa");
		await installed.says("Código inválido ou vencido. Peça outro em casa.");
		assert.equal(await installed.page(`document.querySelector("input").value`), "aaaa-aaaa", "O erro apagou o que foi digitado");
		await installed.photo("código");
		internet.seen.length = 0;
		await type(`${code.slice(0, 4).toLowerCase()} - ${code.slice(4)}`);
		await until(installed.page, playing, "O vídeo não chegou ao app instalado", 20_000);
		await installed.photo("vídeo");
		assert.match(internet.seen.find((url) => url.startsWith("/ws")), /&formats=avc1/, "O vídeo esperou mais uma ida e volta");
		// A browser elsewhere uses the code at once. Its video is the only one in HD.
		const android = await phone("fora-android", ANDROID);
		await android.window.loadURL(`https://${name}/#${await pair()}`);
		await until(android.page, playing, "O Android não entrou pelo link", 20_000);
		assert.equal(await android.page("location.hash"), "");
		await android.page(`document.querySelector("button.camera").click()`);
		await android.page(`document.querySelector('[aria-label="Trocar a qualidade"]').click()`);
		await until(android.page, playing, "O HD não abriu", 20_000);
		await android.page(`document.querySelector('[aria-label="Trocar a qualidade"]').click()`);
		await android.page(`document.querySelector('[aria-label="Trocar a qualidade"]').click()`);
		await until(android.page, playing, "O HD não voltou logo depois de sair dele", 8000);
		// In the house, the video leaves the internet by itself, and comes back when that network is gone.
		const way = (text) => `document.querySelector(".way")?.textContent === ${JSON.stringify(text)}`;
		const videos = "[...document.querySelectorAll('video')].filter(v => v.videoWidth && !v.paused).length";
		await android.page(`document.querySelector('[aria-label="Trocar a qualidade"]').click()`);
		await until(android.page, way("Rede de casa"), "O vídeo não passou para a rede de casa", 20_000);
		assert.equal(await android.page(videos), 1, "Ficaram dois vídeos da mesma câmera");
		assert.ok(internet.seen.some(url => url.includes("path=data&formats=")), "Missing local MSE negotiation");
		assert.equal(await android.page("window.links.some(l => l.sctp?.state === 'connected')"), true, "No active data channel");
		await android.photo("em casa");
		// A browser that takes only WebRTC goes by the other port of the house.
		const other = () => android.page(`document.querySelector('[aria-label="Trocar a qualidade"]').click()`);
		await android.page("window.source = window.MediaSource; window.MediaSource = undefined");
		await other();
		await until(android.page, `${way("Rede de casa")} && document.querySelector("video.direct.shown")?.srcObject && ${playing}`, "O vídeo por WebRTC não abriu na rede de casa", 20_000);
		assert.ok(internet.seen.some((url) => url.includes("path=direct")), "O vídeo não passou pela porta direta");
		await android.page("window.MediaSource = window.source; 0");
		await other();
		await until(android.page, `${way("Rede de casa")} && ${playing}`, "O vídeo não voltou ao caminho de antes", 20_000);
		await android.page("window.links.forEach(l => l.close())");
		await until(android.page, `${way("Internet")} && ${playing} && !document.querySelector("video.direct")`, "O vídeo não voltou pela internet", 8000);
		await android.photo("pela internet");
		// With sound on, the way that has no sound does not take its place.
		await android.push("Som");
		await android.page("dispatchEvent(new Event('online'))");
		await wait(4500);
		assert.equal(await android.page(`${way("Internet")} && !document.querySelector("video.direct.shown") && !document.querySelector(".single video").muted`), true, "O caminho sem som tomou o lugar do outro");
		// A camera that failed for a moment is asked again, and its old picture does not pass for a live one.
		await android.page(`(() => { const v = document.querySelector("remote-camera"); window.old = v.ws; v.near = { shown: true, video: document.createElement("video"), close() {} }; v.replacing = true; v.onmessage.mjpeg({ type: "error", value: "mse: timeout" }); })()`);
		assert.equal(await android.page(`document.querySelector("remote-camera").near === null`), true, "A imagem antiga ficou na tela");
		await android.says("A câmera demorou demais para responder.", 3000);
		await until(android.page, `document.querySelector("remote-camera").ws && document.querySelector("remote-camera").ws !== window.old && ${playing}`, "A câmera que falhou não foi tentada de novo", 25_000);
		await checkMoveAndTalk(run, { android, installed, speaker, ptz });
		// The camera on screen grows without opening again.
		await installed.page(`window.before = document.querySelector("remote-camera"); document.querySelector("button.camera").click()`);
		await wait(300);
		assert.deepEqual(await installed.page(`[document.querySelector(".single remote-camera") === window.before, ${videos}, document.querySelector(".status").textContent]`), [true, 1, ""], "Ampliar abriu a câmera de novo");
		// What was recorded, only after somebody in the house allows it.
		const recorded = `[...document.querySelectorAll("button")].some(b => b.textContent === "Gravações")`;
		assert.equal(await installed.page(recorded), false, "As gravações apareceram sem permissão");
		const { devices } = await run("myLocalCam.outside.state()");
		assert.deepEqual(devices.map((d) => d.recordings), [false, false]);
		const allow = (recordings) => run(`myLocalCam.outside.changeDevice(${JSON.stringify(devices[0].id)}, { recordings: ${recordings} })`);
		await allow(true);
		await until(installed.page, recorded, "O botão das gravações não apareceu", 10_000);
		assert.equal(await android.page(recorded), false, "A permissão passou para o outro celular");
		// In another time zone the phone may be in another day, and the one of the server is what opens.
		await installed.page("window.year = Date.prototype.getFullYear; Date.prototype.getFullYear = () => 2020; 0");
		await installed.push("Gravações");
		await until(installed.page, `document.querySelectorAll(".track span").length > 0`, "O celular não mostra o que foi gravado");
		await installed.page("Date.prototype.getFullYear = window.year; 0");
		assert.equal(await installed.page(`document.querySelectorAll("remote-camera").length`), 0, "O vídeo ao vivo disputa a internet com a gravação");
		await installed.push("Há 2 minutos");
		const watching = `[...document.querySelectorAll(".replay video")].some(v => v.style.visibility === "visible" && v.videoWidth === 320 && v.currentTime > 0.5 && !v.paused)`;
		await until(installed.page, watching, "A gravação não abriu fora de casa", 25_000);
		await installed.photo("gravação");
		assert.deepEqual(await installed.page(`[document.documentElement.scrollWidth <= innerWidth, document.querySelector(".panel").getBoundingClientRect().bottom <= innerHeight]`), [true, true], "As gravações não cabem no celular");
		assert.equal(await installed.page(`[...document.querySelectorAll(".replay a, .replay [download], .replay video[controls]")].length`), 0, "A página oferece baixar");
		// With a slow connection it explains, and goes on by itself.
		await installed.page("history.back()");
		await until(installed.page, playing, "A câmera não voltou ao vivo", 20_000);
		internet.slow = true;
		await installed.push("Gravações");
		await until(installed.page, `document.querySelectorAll(".track span").length > 0`, "O dia não abriu de novo");
		await installed.push("Há 2 minutos");
		// What had already arrived still plays for some seconds.
		await installed.says("Conexão lenta: o vídeo gravado vem em HD", 30_000);
		await installed.photo("gravação lenta");
		internet.slow = false;
		await until(installed.page, `${watching} && !document.querySelector(".replay .status").textContent`, "A gravação não continuou sozinha", 15_000);
		await allow(false);
		await until(installed.page, `!document.querySelector(".replay") && !${recorded} && ${playing}`, "Sem a permissão, a gravação continuou na tela", 20_000);
		await installed.page("history.back()");
		await until(installed.page, `!document.querySelector(".single") && ${playing}`, "A grade não voltou", 20_000);
		await until(run, `myLocalCam.outside.state().then(s => s.devices.length === 2 && s.devices.every(d => d.watching))`, "O app não diz quem está assistindo");
		// Three at a time. The fourth is told why, and opens by itself when one leaves.
		const [third, fourth] = [await phone("fora-terceiro", ANDROID), await phone("fora-quarto", ANDROID)];
		await third.window.loadURL(`https://${name}/#${await pair()}`);
		await until(third.page, playing, "O terceiro celular não abriu o vídeo", 20_000);
		await fourth.window.loadURL(`https://${name}/#${await pair()}`);
		await fourth.says("Já há aparelhos demais assistindo.", 15_000);
		await fourth.photo("lotado");
		third.window.destroy();
		await until(fourth.page, playing, "O quarto celular não abriu quando outro saiu", 25_000);
		fourth.window.destroy();
		// The house without internet: the installed app opens and explains.
		await until(installed.page, `navigator.serviceWorker.ready.then(() => caches.keys()).then(k => k.length === 1)`, "O aviso de falta de conexão não foi guardado");
		await installed.page(`localStorage.setItem("local", "http://127.0.0.1:8377")`);
		await android.hold(".arrow.left");
		await until(async () => ptz.turns.at(-1)?.move, "", "A câmera não se moveu antes da queda");
		const cut = Date.now();
		internet.drop();
		await until(async () => !ptz.turns.at(-1).move, "", "A câmera continuou se movendo sem conexão", 3000);
		assert.ok(ptz.turns.at(-1).at - cut <= 1500, `A câmera parou ${ptz.turns.at(-1).at - cut} ms depois da queda`);
		await installed.says("Sem contato com a casa", 15_000);
		await installed.window.loadURL(`https://${name}/`);
		await installed.says("Abrir pela rede de casa");
		await installed.photo("sem contato");
		const files = await installed.page("caches.keys().then(async ([k]) => (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname))");
		assert.ok(files.includes("/app.js") && !files.some((file) => /api|ws|icon|gravac/.test(file)), `O app guardou o que não devia: ${files}`);
		internet.down = false;
		await until(installed.page, playing, "O app não voltou sozinho", 25_000);
		// It opens from what is kept, and a new version takes its place by itself.
		internet.seen.length = 0;
		await installed.window.loadURL(`https://${name}/`);
		await until(installed.page, playing, "O app guardado não abriu", 20_000);
		assert.deepEqual(internet.seen.filter((url) => url === "/" || url === "/app.js"), [], "O app guardado esperou pela internet");
		await installed.page(`window.before = 1; new MutationObserver(() => { const e = document.getElementById("updating"); if (!e.hidden) sessionStorage.setItem("seen", e.textContent); }).observe(document.getElementById("updating"), { attributes: true })`);
		internet.newer = true;
		await installed.page(`document.dispatchEvent(new Event("visibilitychange"))`);
		await until(installed.page, `!window.before && sessionStorage.getItem("seen") === "Atualizando o app…" && ${playing}`, "O app não se atualizou", 25_000);
		await wait(2500);
		assert.equal(await installed.page("performance.getEntriesByType('navigation')[0].type + document.getElementById('updating').hidden"), "reloadtrue");
		// Removed at home, both end at once.
		await run("myLocalCam.outside.revoke(null)");
		await installed.says("Conectar este aparelho");
		await android.says("Conectar este aparelho");
	} finally {
		for (const window of windows) if (!window.isDestroyed()) window.destroy();
		internet.close();
	}
}
/** Moving and speaking, only after somebody allows it at home. */
async function checkMoveAndTalk(run, { android, installed, speaker, ptz }) {
	const { devices } = await run("myLocalCam.outside.state()");
	const allow = (name, control) => run(`myLocalCam.outside.changeDevice(${JSON.stringify(devices.find((device) => device.name === name).id)}, { control: ${control} }).then(() => 0)`);
	const shows = (selector) => `(() => { const b = document.querySelector("${selector}"); return !!b && b.getClientRects().length > 0; })()`;
	const move = "button[aria-label='Mostrar os controles de movimento']";
	const is = (check, message, time) => until(async () => check(), "", message, time);
	assert.equal(await android.page(`!document.querySelector("${move}") && !document.querySelector(".talk")`), true, "O celular move e fala sem permissão");
	await allow("Android", true);
	await until(android.page, `${shows(move)} && ${shows(".talk")}`, "Os controles não apareceram", 15_000);
	await android.page(`document.querySelector("${move}").click()`);
	await until(android.page, shows(".arrow.up"), "As setas não abriram");
	await until(android.page, `document.querySelector(".places").textContent === "InícioGaragem"`, "As posições salvas não apareceram");
	await android.photo("mover");
	assert.deepEqual(await android.page(`[...document.querySelectorAll(".controls button, .pad button")].filter(b => b.getClientRects().length).filter(b => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || r.width < 44 || r.height < 44; }).map(b => b.textContent)`), [], "Um controle ficou fora da tela ou pequeno demais");
	// Held, it goes on. Released, it stops.
	let release = await android.hold(".arrow.up");
	await wait(1700);
	assert.ok(ptz.turns.filter((turn) => turn.move).length >= 3, "O movimento não foi renovado");
	assert.equal(ptz.turns.some((turn) => !turn.move), false, "A câmera parou com o botão pressionado");
	assert.match(ptz.turns[0].body, /x="0" y="0.5"/);
	await release();
	await is(() => !ptz.turns.at(-1).move, "A câmera não parou ao soltar", 1500);
	await wait(300);
	// A touch is a short movement.
	ptz.turns.length = 0;
	await (await android.hold(".arrow.right"))();
	await is(() => ptz.turns.length > 1 && !ptz.turns.at(-1).move, "O toque não moveu e parou");
	assert.ok(ptz.turns.at(-1).at - ptz.turns[0].at < 1000, "O toque virou um movimento longo");
	await android.page(`[...document.querySelectorAll(".places button")].at(-1).click()`);
	await is(() => ptz.log.at(-1) === "ir 1", "A posição salva não foi chamada");

	// The voice, and only one at a time.
	await android.push("Som");
	const asked = Date.now();
	release = await android.hold(".talk");
	await until(android.page, `document.querySelector(".talk").textContent === "Falando"`, "A fala não abriu", 10_000);
	await is(() => speaker.log.packets > 3, "A câmera não recebeu a voz");
	console.log(`fala: a câmera ouviu ${Date.now() - asked} ms depois do toque`);
	assert.equal(await android.page(`document.querySelector("remote-camera").muted`), true, "O som da câmera ficou ligado durante a fala");
	await android.photo("falando");
	await allow("iPhone", true);
	await installed.page(`document.querySelector("button.camera").click()`);
	await until(installed.page, shows(".talk"), "O outro celular não pode falar", 15_000);
	const second = await installed.hold(".talk");
	await installed.says("Em uso por outra pessoa.");
	await installed.photo("em uso");
	await second();
	await release();
	await wait(600);
	let { packets } = speaker.log;
	await wait(600);
	assert.equal(speaker.log.packets, packets, "A câmera ouviu depois de soltar");
	assert.equal(await android.page(`document.querySelector("remote-camera").muted`), false, "O som da câmera não voltou");
	// Taken away at home while it moves and speaks.
	release = await android.hold(".talk");
	await is(() => speaker.log.packets > packets + 2, "A fala não abriu de novo");
	await android.page(`document.querySelector(".arrow.up").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); 0`);
	await is(() => ptz.turns.at(-1).move, "A câmera não se moveu pelo teclado");
	const taken = Date.now();
	await allow("Android", false);
	await is(() => !ptz.turns.at(-1).move, "A câmera continuou sem permissão", 1500);
	assert.ok(ptz.turns.at(-1).at - taken < 1000, "A retirada da permissão demorou a parar a câmera");
	await wait(500);
	({ packets } = speaker.log);
	await wait(500);
	assert.equal(speaker.log.packets, packets, "A fala continuou sem permissão");
	await release();
	await until(android.page, `!document.querySelector("${move}") && !document.querySelector(".talk")`, "Os controles ficaram na tela", 10_000);
	await allow("Android", true);
	await until(android.page, shows(move), "Os controles não voltaram", 15_000);
	await android.page(`document.querySelector("${move}").click()`);
	await until(android.page, playing320, "O vídeo parou durante os testes", 20_000);
	await installed.page("history.back()");
}
const playing320 = `[...document.querySelectorAll("video")].some(v => v.videoWidth === 320 && !v.paused)`;
/** A phone that will come from the internet: granted, changed and removed in Settings. */
/** A server left behind: the notice, the command, and the button only after the administrator allows it. */
async function checkUpgrade(run, server, readable) {
	const says = (text) => until(run, `document.body.innerText.includes(${JSON.stringify(text)})`, `O app não mostra: ${text}`, 20_000);
	const has = (text) => run(`[...document.querySelectorAll("button")].some(b => b.textContent === ${JSON.stringify(text)})`);
	const newest = await run("myLocalCam.server.state().then(s => s.newest)");
	await click(run, "Ao vivo");
	await run("myLocalCam.settings.updatePreferences({ updateCheck: true })");
	await says(`O servidor usa a versão 0.0.9. A mais nova é a ${newest}.`);
	await readable("aviso do servidor");
	await click(run, "Agora não");
	await until(run, `!document.body.innerText.includes("O servidor usa a versão")`, "O aviso não fechou");
	await click(run, "Configurações");
	await says("sudo mylocalcam-server updates on");
	await says(`/releases/download/v${newest}/MyLocalCam-Server-${newest}-amd64.deb`);
	assert.equal(await has("Atualizar servidor"), false, "O botão apareceu sem ser ativado");
	await assert.rejects(run("myLocalCam.server.upgrade()"));
	await server.upgrade.turnOn();
	await until(run, `[...document.querySelectorAll("button")].some(b => b.textContent === "Atualizar servidor")`, "O botão não apareceu", 10_000);
	await click(run, "Atualizar servidor");
	await says("A gravação de todas as câmeras para por alguns segundos.");
	assert.deepEqual(server.upgrade.asked, [], "Pediu sem confirmar");
	await readable("confirmar a atualização");
	await click(run, "Atualizar agora");
	await says(`O servidor está baixando e conferindo a versão ${newest}…`);
	assert.deepEqual(server.upgrade.asked, [`${newest}\n`]);
	server.upgrade.tell({ state: "installing", version: newest });
	await says(`O servidor está instalando a versão ${newest}.`);
	// The installation restarts the service.
	await click(run, "Ao vivo");
	await server.kill();
	await says("Atualizando o servidor…");
	await readable("servidor atualizando");
	server.upgrade.tell({ state: "failed", version: newest, reason: "reverted" });
	await server.start();
	await says("A versão nova não funcionou, e o servidor voltou para a anterior.");
	await click(run, "Agora não");
	await run("myLocalCam.settings.updatePreferences({ updateCheck: false })");
}
async function checkOutside(run, server, readable) {
	const name = "cameras.example.org";
	const said = (text) => until(run, `document.body.innerText.includes(${JSON.stringify(text)})`, `Ajustes não mostra: ${text}`);
	const label = (text) => `document.querySelector('[aria-label=${JSON.stringify(text)}]')`;
	const replays = `[...document.querySelectorAll("label")].find(l => l.textContent === "Ver gravações").querySelector("input")`;
	const grant = async () => {
		await click(run, "Liberar um celular");
		assert.equal(await run(`[...${label("Câmeras que ele poderá ver")}.querySelectorAll("input")].some(i => i.checked)`), false, "Uma câmera veio marcada");
		assert.equal(await run(`[...document.querySelectorAll("button")].find(b => b.textContent === "Criar código").disabled`), true);
		await run(`${label("Câmeras que ele poderá ver")}.querySelector("input").click()`);
		assert.equal(await run(`${replays}.checked`), false, "As gravações vieram marcadas");
		await readable("escolha de fora");
		await click(run, "Criar código");
		await until(run, "myLocalCam.outside.state().then(s => !!s.pairing)", "O código não foi criado");
		await until(run, `Boolean(${label("QR code para conectar um aparelho")})`, "O QR não apareceu");
		await readable("código de fora");
		const { pairing } = await run("myLocalCam.outside.state()");
		const paired = await server.visit(name, "/api/pair", { method: "POST", headers: { "User-Agent": "iPhone" }, body: JSON.stringify({ code: pairing.code }) });
		assert.equal(paired.status, 204);
		await until(run, `Boolean(${label("Celulares com acesso fora de casa")})`, "O celular não apareceu na lista");
		return paired.cookie;
	};
	const state = (Cookie) => server.visit(name, "/api/state", { headers: { Cookie } });
	await click(run, "Configurações");
	await said("A VPS não responde.");
	const Cookie = await grant();
	assert.match((await state(Cookie)).text, /Portão/);
	await said("203.0.113.7");
	await run(`${label("Editar iPhone")}.click()`);
	await fill(run, '[aria-label="Nome do aparelho"]', "Celular da mãe");
	await run(`${label("Câmeras deste aparelho")}.querySelector("input").click()`);
	assert.equal(await run(`${replays}.checked`), false, "O celular já via as gravações");
	await run(`${replays}.click()`);
	await readable("celular de fora");
	await click(run, "Salvar");
	await said("Celular da mãe");
	await said("vê gravações");
	assert.equal(JSON.parse((await state(Cookie)).text).recordings, true);
	await said("Nenhuma câmera");
	assert.doesNotMatch((await state(Cookie)).text, /Portão/);
	await run(`${label("Remover o acesso de Celular da mãe")}.click()`);
	await until(run, `!${label("Celulares com acesso fora de casa")}`, "O celular removido continua na lista");
	assert.equal((await state(Cookie)).status, 401);
	await grant();
}
/** Looks at the screen in both sizes and both themes, and keeps what it found hard to read. */
function reader(run, win) {
	const found = [];
	const audit = async (where) => {
		await wait(400);
		if (process.env.SMOKE_FOTOS) fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, `server-${where.replace(/ /g, "-")}.png`), (await win.webContents.capturePage()).toPNG());
		for (const problem of await run(AUDIT)) found.push(`${where}: ${problem}`);
	};
	const readable = async (where) => {
		for (const [width, height] of [[1280, 800], [960, 516]]) {
			win.setSize(width, height);
			for (const theme of ["light", "dark"]) {
				await run(`myLocalCam.settings.updatePreferences({ theme: "${theme}" })`);
				await audit(`${where} ${width} ${theme}`);
			}
		}
	};
	return { found, audit, readable };
}
/** The access from the internet, with a server linked to a VPS that does not answer. */
async function checkFromOutside(run, win) {
	const { startServer } = require("./server-test.cjs");
	const { startSpeaker } = require("./speaker.cjs");
	const own = await startSpeaker();
	const ptz = await startOnvif({ url: own.url, positions: [["1", "Garagem"]] });
	const server = await startServer({ mediaPort: RTC_PORT, version: "0.0.9" });
	try {
		const date = "2026-01-01T00:00:00.000Z";
		const backup = path.join(server.base, "backup.json");
		fs.writeFileSync(backup, JSON.stringify({
			format: "mylocalcam-backup", version: 1, layouts: [], selectedLayoutId: null,
			cameras: [{ id: "portao-1", name: "Portão", sourceType: "rtsp", xaddrs: ptz.xaddrs, username: "", password: "", lowQualitySource: own.url, highQualitySource: own.url, enabled: true, fitMode: "cover", createdAt: date, updatedAt: date }],
		}));
		server.command("import", backup);
		await server.kill();
		server.linkOutside("cameras.example.org");
		await server.start();
		server.command("disk", "add", server.disk, "--limit", "2GB");
		await click(run, "Configurações");
		await fill(run, "#server-code", server.command("pair").split("\n")[0]);
		await click(run, "Conectar");
		await until(run, `document.querySelectorAll("[name=camera-place]").length === 2`, "Ajustes não oferece os dois lugares");
		await run(`document.querySelectorAll("[name=camera-place]")[1].click()`);
		await until(run, `document.querySelector("header")?.innerText.includes("Servidor: ") && myLocalCam.cameras.list().then(l => l.length === 1)`, "O app não passou para o servidor", 20_000);
		await checkAway(run, server, { speaker: own, ptz });
		const { found, audit, readable } = reader(run, win);
		await checkUpgrade(run, server, readable);
		await checkOutside(run, server, readable);
		await run("window.before = true; void myLocalCam.settings.updatePreferences({ language: 'en' }).catch(() => {}); 0");
		await until(run, `!window.before && document.documentElement.lang === "en-US" && document.querySelector("header")?.innerText.includes("Server: ")`, "O app não passou para inglês", 20_000);
		await click(run, "Settings");
		await until(run, `document.body.innerText.includes("End all access")`, "Ajustes em inglês não mostra os celulares de fora");
		await click(run, "Grant access to a phone");
		await audit("fora em inglês");
		assert.deepEqual(await run(LEFTOVERS), [], "Ficou texto em português");
		assert.deepEqual(found, [], "Problemas de leitura");
	} finally {
		await server.stop();
		own.stop();
	}
}
async function checkServer(run, win) {
	const { startServer } = require("./server-test.cjs");
	const own = await startCamera();
	const server = await startServer({ mediaPort: RTC_PORT });
	try {
		const list = () => run("myLocalCam.cameras.list().then(l => l.map(c => c.name))");
		const badge = (text) => until(run, `document.querySelector("header").innerText.includes(${JSON.stringify(text)})`, `O topo não mostra ${text}`, 20_000);
		const choose = async (index) => {
			await click(run, "Configurações");
			await until(run, `document.querySelectorAll("[name=camera-place]").length === 2`, "Ajustes não oferece os dois lugares");
			await run(`document.querySelectorAll("[name=camera-place]")[${index}].click()`);
		};
		const add = (name, url) => run(`myLocalCam.cameras.create({ name: "${name}", xaddrs: "", username: "", password: "", lowQualityUrl: "${url}", highQualityUrl: "${url}" }).then(async (c) => { const l = await myLocalCam.layouts.getSelected(); await myLocalCam.layouts.update({ ...l, tiles: [{ id: "q", cameraId: c.id, x: 0, y: 0, width: 6, height: 5 }] }) })`);
		await add("Local", own.url);
		assert.equal(await run(`document.querySelector("header").innerText.includes("Este computador")`), false, "A etiqueta apareceu sem servidor");

		await click(run, "Configurações");
		await fill(run, "#server-code", server.command("pair").split("\n")[0]);
		await click(run, "Conectar");
		await badge("Este computador");
		assert.deepEqual(await list(), ["Local"], "O app trocou de lugar sozinho");
		await choose(1);
		await badge("Servidor: ");
		await click(run, "Copiar 1 câmera");
		await until(run, "myLocalCam.cameras.list().then(l => l.length === 1)", "A cópia não chegou ao servidor");
		assert.match(server.command("status"), /Local/);
		server.command("disk", "add", server.disk, "--limit", "2GB");
		await click(run, "Ao vivo");
		await seeVideo(run, 30_000);
		assert.equal(await run(`document.querySelector(".camera-card video").srcObject instanceof MediaStream`), true, "O vídeo não veio por WebRTC");

		// Only the server changes.
		const [{ id }] = await run("myLocalCam.cameras.list()");
		await run(`myLocalCam.cameras.getEditable("${id}").then(c => myLocalCam.cameras.update("${id}", { ...c, password: "", name: "Renomeada" }))`);
		assert.match(server.command("status"), /Renomeada/);
		await until(run, `document.querySelector(".camera-card").innerText.includes("Renomeada")`, "O nome novo não chegou à tela");

		// A clip goes through the tunnel to a folder of this computer.
		const folder = path.join(base, "trechos");
		fs.mkdirSync(folder);
		dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
		await run("myLocalCam.photos.chooseFolder()");
		assert.deepEqual(await run(`myLocalCam.clips.start("${id}", "high")`), { state: "recording" });
		await wait(2500);
		await run("myLocalCam.clips.stop()");
		const clips = fs.readdirSync(folder);
		assert.equal(clips.length, 1, "O trecho não foi salvo");
		assert.ok(fs.statSync(path.join(folder, clips[0])).size > 20_000, "O trecho está vazio");

		// The floating camera of the server, without touching the one of this computer.
		const opened = new Promise((resolve) => app.once("browser-window-created", (_, created) => {
			created.focus = () => {};
			resolve(created);
		}));
		await run("myLocalCam.floating.update({ enabled: true }).then(() => myLocalCam.floating.adjust(true))");
		const small = await opened;
		await until((code) => small.webContents.executeJavaScript(code), `document.querySelector("video")?.videoWidth === 320 && document.querySelector(".camera-label").textContent === "Renomeada"`, "A flutuante não mostrou a câmera do servidor", 25_000);
		await run("myLocalCam.floating.update({ enabled: false })");

		// Locking closes the connection, and the server goes on.
		await definePassword(run, "test-only");
		await click(run, "Bloquear agora (Ctrl+Shift+L)");
		await wait(500);
		assert.doesNotMatch(server.command("computer", "list"), /: connected/, "Bloqueado, o app continuou conectado");
		await unlockByScreen(run, "test-only");
		await badge("Servidor: ");
		await click(run, "Ao vivo");
		await seeVideo(run, 30_000);
		await run('myLocalCam.settings.setUnlockPassword(null, "test-only")');

		const { found, audit, readable } = reader(run, win);
		await readable("ao vivo");
		await checkSaved(run, folder, audit);
		// A camera that is down: what the server kept of it is still one click away, in the grid.
		const down = await run(`myLocalCam.cameras.create({ name: "Fora", xaddrs: "", username: "", password: "", lowQualityUrl: "rtsp://127.0.0.1:9/a", highQualityUrl: "" }).then(async (c) => { const l = await myLocalCam.layouts.getSelected(); await myLocalCam.layouts.update({ ...l, tiles: [...l.tiles, { id: "f", cameraId: c.id, x: 6, y: 0, width: 6, height: 5 }] }); return c.id })`);
		// A page is not told of what it changed by itself.
		win.webContents.send("session:change", "data");
		const offline = `[...document.querySelectorAll(".camera-card")].find(c => c.getAttribute("aria-label") === "Fora")?.querySelector(".camera-offline-hatch")`;
		const open = `[...(${offline}?.querySelectorAll("button") ?? [])].find(b => b.textContent.trim() === "Gravações")`;
		await until(run, `Boolean(${open})`, "A câmera fora do ar não oferece as gravações", 50_000);
		await audit("fora do ar");
		await run(`${open}.click()`);
		await until(run, `Boolean(document.querySelector('section[aria-label="Gravações de Fora"]'))`, "As gravações da câmera fora do ar não abriram");
		await escape(run);
		await until(run, `!document.querySelector("section[aria-label^=Gravações]")`, "Esc não volta para a grade");
		await run(`myLocalCam.cameras.remove("${down}")`);
		win.webContents.send("session:change", "data");
		await until(run, `document.querySelectorAll(".camera-card").length === 1`, "A câmera não saiu da grade");
		await click(run, "Configurações");
		await until(run, `document.querySelector('[aria-label="Gravação de cada câmera"]')?.innerText.includes("gravando em teste")`, "Ajustes não mostra a gravação");
		await run(`(() => { const s = document.querySelector('[aria-label="Disco de Renomeada"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "teste"); s.dispatchEvent(new Event("change", { bubbles: true })) })()`);
		await until(run, `myLocalCam.server.places().then(p => p.cameras[0].chosenDisk === "teste")`, "O disco da câmera não mudou");
		await until(run, `document.body.innerText.includes("Computadores conectados") && document.body.innerText.includes("Vale no servidor")`, "Ajustes não mostra o servidor");
		await click(run, "Conectar outro computador");
		await until(run, `document.body.innerText.includes("Copiar código")`, "Sem o código para outro computador");
		// The access from the internet is off, and a wrong code changes nothing.
		await until(run, `!!document.querySelector("#outside-code")`, "Ajustes não mostra o acesso fora de casa");
		await fill(run, "#outside-code", "mlcb1:errado");
		await click(run, "Vincular");
		await until(run, `[...document.querySelectorAll("[role=alert]")].some((e) => e.innerText.includes("não é um código da VPS"))`, "O código errado não foi explicado");
		assert.deepEqual(await run("myLocalCam.outside.state()"), { link: null, enabled: false, status: "off", failure: null, direct: null, devices: [], pairing: null });
		await fill(run, "#outside-code", "");
		await readable("ajustes");
		assert.equal(await run(`Boolean(document.querySelector("#remote-keep-awake"))`), false);

		const phone = await openPhone(run, id);
		await phone.push("Ver o que foi gravado");
		await until(run, `Boolean(document.querySelector('[aria-label^="Editar "]'))`, "O celular não apareceu em Ajustes");
		await run(`document.querySelector('[aria-label^="Editar "]').click()`);
		const may = `[...document.querySelectorAll("li label")].find(l => l.textContent.includes("Pode rever gravações")).querySelector("input")`;
		assert.equal(await run(`${may}.checked`), true, "Rever gravações não vem ligado");
		await run(`${may}.click()`);
		await audit("aparelho");
		await run(`${may}.closest("form").requestSubmit()`);
		await until(run, `document.body.innerText.includes("só ao vivo")`, "A permissão não foi salva");
		await until(phone.page, `!document.querySelector(".replay") && !document.querySelector('[aria-label="Ver o que foi gravado"]')`, "Sem a permissão, a página ainda mostra as gravações");
		await run("myLocalCam.remote.state().then(s => myLocalCam.remote.changeDevice(s.devices[0].id, { recordings: true }))");

		await click(run, "Ao vivo");
		const identity = path.join(server.disk, "MyLocalCam/disco.json");
		fs.renameSync(identity, `${identity}.fora`);
		await until(run, `document.body.innerText.includes("O disco teste não está em uso")`, "O disco que saiu não virou aviso", 25_000);
		await audit("aviso");
		await until(phone.page, `document.querySelector("#warnings").textContent === "O disco teste não está em uso: foi retirado ou falhou."`, "O aviso não chegou ao celular");
		await phone.photo("aviso");
		phone.window.destroy();
		fs.renameSync(`${identity}.fora`, identity);
		await until(run, `!document.body.innerText.includes("O disco teste não está em uso")`, "O aviso não saiu com a volta do disco", 25_000);
		await server.kill();
		await until(run, `document.querySelector("main").inert && document.body.innerText.includes("Servidor sem resposta")`, "A queda não apareceu");
		await readable("sem resposta");
		await click(run, "Abrir Ajustes");
		await until(run, `document.body.innerText.includes("O endereço mudou")`, "Sem o servidor, Ajustes não abre");
		await audit("ajustes sem resposta");
		await click(run, "Ao vivo");
		await server.start();
		await until(run, `!document.querySelector("main").inert`, "O app não voltou sozinho", 30_000);
		await seeVideo(run, 30_000);

		await run("window.before = true; void myLocalCam.settings.updatePreferences({ language: 'en' }).catch(() => {}); 0");
		await until(run, `!window.before && document.documentElement.lang === "en-US" && document.querySelector("header")?.innerText.includes("Server: ")`, "O app não passou para inglês", 20_000);
		await click(run, "Settings");
		await until(run, `document.body.innerText.includes("Connected computers")`, "Ajustes em inglês não mostra o servidor");
		assert.deepEqual(await run(LEFTOVERS), [], "Ficou texto em português");
		await run("window.before = true; void myLocalCam.settings.updatePreferences({ language: 'pt' }).catch(() => {}); 0");
		await until(run, `!window.before && document.documentElement.lang === "pt-BR"`, "O app não voltou ao português", 20_000);
		await badge("Servidor: ");

		await run("window.before = true");
		await choose(0);
		await until(run, "!window.before", "As janelas não recarregaram", 20_000);
		await badge("Este computador");
		assert.deepEqual(await list(), ["Local"], "O cadastro deste computador mudou");
		assert.equal(await run("myLocalCam.settings.getPreferences().then(p => p.offlineAlerts.cameraIds.length)"), 0);
		await click(run, "Ao vivo");
		await seeVideo(run, 30_000);

		server.command("computer", "remove", os.hostname());
		await choose(1);
		await until(run, `document.body.innerText.includes("O servidor não reconhece mais este computador")`, "O acesso removido não apareceu", 20_000);
		await click(run, "Usar este computador");
		await badge("Este computador");
		assert.deepEqual(found, [], "Problemas de leitura");
		assert.doesNotMatch(fs.readFileSync(path.join(base, "mylocalcam.json"), "utf8"), /"token":\s*"[\w-]{43}"/, "O acesso ao servidor ficou legível");
	} finally {
		await server.stop();
		own.stop();
	}
}
/** Every visible text and control of the page. Over a video the background is unknown, so there only the size counts. */
const AUDIT = `(() => {
	const rgba = (text) => { const [r, g, b, a = 1] = text.match(/[\\d.]+/g).map(Number); return [r, g, b, a] }
	const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]))
	const light = (color) => { const [r, g, b] = color.map(c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
	const problems = new Set()
	const visible = (node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && node.getBoundingClientRect().width > 1 && !node.closest("[inert]")
	const walker = document.createTreeWalker(document.querySelector("dialog[open]") ?? document.body, NodeFilter.SHOW_TEXT)
	while (walker.nextNode()) {
		const node = walker.currentNode.parentElement
		const text = walker.currentNode.textContent.trim()
		if (!text || !visible(node) || node.closest("option, script, style")) continue
		const style = getComputedStyle(node)
		if (parseFloat(style.fontSize) < 12) problems.add("letra de " + style.fontSize + ": " + text.slice(0, 40))
		if (node.closest(".camera-card, :disabled, [aria-disabled=true]")) continue
		const layers = []
		for (let at = node; at; at = at.parentElement) layers.unshift(rgba(getComputedStyle(at).backgroundColor))
		const back = layers.reduce((under, top) => over(top, under), [255, 255, 255])
		const [a, b] = [light(over(rgba(style.color), back)), light(back)].sort((x, y) => y - x)
		const ratio = (a + 0.05) / (b + 0.05)
		if (ratio < 4.5) problems.add("contraste " + ratio.toFixed(2) + ": " + text.slice(0, 40) + " (" + node.className + ")")
	}
	for (const node of document.querySelectorAll("button, input, select, textarea, [role=switch], [tabindex='0']")) {
		if (!visible(node)) continue
		const name = node.getAttribute("aria-label") || node.getAttribute("aria-labelledby") || node.title || node.labels?.length || node.placeholder || (node.tagName !== "SELECT" && node.textContent.trim())
		if (!name) problems.add("sem nome: " + node.outerHTML.slice(0, 160))
	}
	for (const node of document.querySelectorAll("header button, main button, main input, main select")) {
		const { left, right } = node.getBoundingClientRect()
		if (visible(node) && !node.closest(".camera-card") && (left < -1 || right > innerWidth + 1)) problems.add("fora da tela: " + (node.title || node.textContent || node.id))
	}
	if (document.documentElement.scrollWidth > innerWidth + 1) problems.add("a página passou da largura")
	return [...problems]
})()`;
const LEFTOVERS = `(() => {
	const texts = [...document.querySelectorAll("body *")].flatMap(n => [
		...[...n.childNodes].filter(c => c.nodeType === 3).map(c => c.data), n.title, n.ariaLabel, n.placeholder,
	]);
	return [...new Set(texts.filter(x => x && /[À-ÖØ-öø-ú]|\\b(de|para|com|uma?|não|câmeras?)\\b/i.test(x.replace(/Portão|Layout padrão|Português|https:\\/\\/\\S+/g, ""))))];
})()`;
/** Changing the language reloads the page, and nothing is left in Portuguese. */
async function checkEnglish(run, win, audit, found) {
	win.setSize(960, 516);
	await run("window.before = true; void myLocalCam.settings.updatePreferences({ language: 'en' }).catch(() => {}); 0");
	await until(run, `!window.before && document.documentElement.lang === "en-US" && Boolean(document.querySelector('[title="Cameras"]'))`, "O app não passou para inglês", 20_000);
	for (const screen of ["Live", "Cameras", "Settings", "Edit layout"]) {
		if (screen === "Edit layout") await click(run, "Live");
		await click(run, screen);
		await audit(`inglês ${screen}`);
		assert.deepEqual(await run(LEFTOVERS), [], `Ficou texto em português em ${screen}`);
	}
	assert.deepEqual(found, [], "Problemas de leitura em inglês");
	assert.match(await run("myLocalCam.cameras.create({ name: 'x', xaddrs: 'tapo://', username: '', password: '', lowQualityUrl: '', highQualityUrl: '' }).then(JSON.stringify, String)"), /Could not complete the operation/);
}
async function checkReading(run, win) {
	await run(`(async () => {
		for (const name of ["Portão", "Garagem"]) await myLocalCam.cameras.create({ name, xaddrs: "", username: "", password: "", lowQualityUrl: "rtsp://127.0.0.1:9/" + name.length, highQualityUrl: "" })
		await myLocalCam.floating.update({ enabled: true })
	})()`);
	await click(run, "Ao vivo");
	await click(run, "Adicionar todas");
	const found = [];
	const audit = async (where) => {
		await wait(400);
		if (process.env.SMOKE_FOTOS) fs.writeFileSync(path.join(process.env.SMOKE_FOTOS, `${where.replace(/ /g, "-")}.png`), (await win.webContents.capturePage()).toPNG());
		for (const problem of await run(AUDIT)) found.push(`${where}: ${problem}`);
	};
	// 960 × 516 is what is left of a Full HD screen at 200%.
	for (const [size, [width, height]] of Object.entries({ normal: [1280, 800], dobro: [960, 516] })) {
		win.setSize(width, height);
		for (const theme of ["dark", "light"]) {
			await run(`myLocalCam.settings.updatePreferences({ theme: "${theme}" })`);
			for (const screen of ["Ao vivo", "Câmeras", "Configurações", "Editar layout"]) {
				if (screen === "Editar layout") await click(run, "Ao vivo");
				await click(run, screen);
				await audit(`${size} ${theme} ${screen}`);
			}
			await click(run, "Ao vivo");
			await run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }))`);
			await audit(`${size} ${theme} atalhos`);
			await run("document.querySelector('dialog[open]').close()");
		}
	}
	assert.deepEqual(found, [], "Problemas de leitura");

	win.setSize(1280, 800);
	await click(run, "Editar layout");
	const tile = `[...document.querySelectorAll(".layout-tile")].find(t => t.getAttribute("aria-label").startsWith("Portão"))`;
	const place = "myLocalCam.layouts.getSelected().then(({ tiles: [t] }) => [t.x, t.y, t.width, t.height])";
	const press = (key, shiftKey = false) => run(`${tile}.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`).then(() => wait(200));
	await run(`myLocalCam.layouts.getSelected().then(l => myLocalCam.layouts.update({ ...l, columns: 12, tiles: l.tiles.map((t, i) => ({ ...t, x: i * 6, y: 0, width: 5, height: 4 })) }))`);
	await click(run, "Ao vivo");
	win.webContents.send("session:change", "data");
	await click(run, "Editar layout");
	await until(run, `Boolean(${tile})`, "O quadro não recebe o teclado");
	await run(`${tile}.focus()`);
	await press("ArrowRight");
	assert.deepEqual(await run(place), [1, 0, 5, 4], "A seta não moveu a câmera");
	await press("ArrowDown", true);
	await press("ArrowLeft", true);
	assert.deepEqual(await run(place), [1, 0, 4, 5], "Shift com setas não mudou o tamanho");
	assert.equal(await run(`document.activeElement === ${tile}`), true, "O foco se perdeu");
	assert.match(await run("[...document.querySelectorAll('.sr-only')].map(n => n.textContent).join()"), /Portão: coluna 2, linha 1, largura 4, altura 5/);
	await click(run, "Ao vivo");
	await checkEnglish(run, win, audit, found);
}
app.once("before-quit", () => camera?.stop());
// Electron ignores `process.exitCode`, and a failure would end as a success.
app.once("quit", () => process.exit(result));
// Only the main window: others are opened by the tests.
app.once("browser-window-created", (_, win) => {
	// Off the screen but shown: a hidden page does not play video.
	if (part !== "fala") win.show = () => win.showInactive();
	win.setPosition(-6000, 100);
	win.webContents.once("did-finish-load", async () => {
		try {
			// Electron hides what failed in the page, so the message says which step it was.
			const run = (code) =>
				win.webContents.executeJavaScript(code).catch((error) => {
					throw new Error(`${error.message}\n${code.trim().slice(0, 200)}`);
				});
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
			if (part === "telas") await answerUpdates(run, "Manter ativado", "Ocultar");
			else await answerUpdates(run, "Desativar");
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
			await { telas: checkScreens, bloqueio: checkLock, cameras: checkCameras, cadastro: checkRegistration, endereco: checkNewAddress, gravacoes: checkRecordings, fala: checkTalkback, aparelhos: checkDevices, flutuante: async (run, win) => { camera = await startCamera(); await checkFloating(run, win); }, leitura: checkReading, server: checkServer, fora: checkFromOutside }[part](run, win);
			console.log(`SMOKE PASS · ${part} · ${Math.round(process.uptime())} s`);
			result = 0;
		} catch (error) {
			console.error(error);
		} finally {
			if (result) console.error(`SMOKE FAILED · ${part}`);
			for (const other of BrowserWindow.getAllWindows()) if (other !== win) other.destroy();
			win.close();
		}
	});
});
setTimeout(() => {
	console.error(`Smoke timeout · ${part}`);
	app.exit(1);
}, ["server", "fora"].includes(part) ? 300_000 : 100_000).unref();
import(pathToFileURL(path.join(base, "main/index.js")).href).catch((error) => {
	console.error(error);
	// Without a window, `quit` would end as a success.
	app.exit(1);
});
