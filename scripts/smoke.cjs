// Exercise a private copy of the Electron build. Never open the operator's profile or ports.
const { app, powerMonitor } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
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
		fs.readFileSync(dest, "utf8").replaceAll("1984", "39184").replaceAll("8555", "39555"),
	);
}
let result = 1;
app.once("before-quit", () => {
	process.exitCode = result;
});
app.on("browser-window-created", (_, win) => {
	win.show = () => {};
	win.webContents.once("did-finish-load", async () => {
		try {
			const run = (code) => win.webContents.executeJavaScript(code);
			await wait(700);
			assert.equal(await run("document.title"), "MyLocalCam");
			assert.equal(await run("Boolean(document.querySelector('[aria-label=\"Navegação principal\"]'))"), true);
			assert.equal(await run("document.querySelector('aside img').naturalWidth > 0"), true);
			assert.equal(await run("myLocalCam.bridge.getStatus().then(s=>s.state)"), "ready");
			assert.equal(
				await run(`new Promise(resolve=>{
 const socket=new WebSocket("ws://127.0.0.1:39184/api/ws?src=smoke")
 socket.onopen=()=>{socket.close();resolve(true)}
 socket.onerror=()=>resolve(false)
 setTimeout(()=>resolve(false),3000)
 })`),
				true,
			);
			for (const selector of ["[title=Câmeras]", "[title=Configurações]"]) {
				await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
				await wait(120);
				assert.equal(
					await run(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-current')`),
					"page",
				);
				assert.equal(await run("Boolean(document.querySelector('[aria-label=\"Voltar para as câmeras\"]'))"), true);
				await run("document.querySelector('[title=\"Ao vivo\"]').click()");
				await wait(120);
				assert.equal(
					await run("document.querySelector('[title=\"Ao vivo\"]').getAttribute('aria-current')"),
					"page",
				);
			}
			await run("document.querySelector('[title=\"Editar layout\"]').click()");
			await wait(120);
			assert.equal(
				await run("document.querySelector('[title=\"Editar layout\"]').getAttribute('aria-current')"),
				"page",
			);
			assert.equal(await run("Boolean(document.querySelector('[aria-label=\"Voltar para as câmeras\"]'))"), true);
			await run("document.querySelector('[aria-label=\"Voltar para as câmeras\"]').click()");
			await wait(120);
			await run("document.querySelector('[title=Configurações]').click()");
			await wait(250);
			assert.match(await run("document.body.innerText"), /Backup e restauração/);
			const [exportStyle, passwordStyle] = await run(`
				["Exportar sem senha", "Definir senha"].map(label => {
					const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === label)
					const css = getComputedStyle(button)
					return [css.backgroundColor, css.color, css.fontSize, css.fontWeight, css.padding, css.borderRadius]
				})
			`);
			assert.deepEqual(exportStyle, passwordStyle);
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
			powerMonitor.getSystemIdleTime = () => 0;
			assert.equal(await run('myLocalCam.settings.verifyUnlockPassword("test-only")'), true);
			for (let i = 0; i < 30; i++) {
				if (await run("myLocalCam.bridge.getStatus().then(s=>s.state==='ready')")) break;
				await wait(200);
			}
			assert.equal(await run("myLocalCam.bridge.getStatus().then(s=>s.state)"), "ready");
			await run('myLocalCam.settings.setUnlockPassword(null,"test-only")');
			console.log("SMOKE PASS · Electron / IPC / WebSocket / settings");
			result = 0;
		} catch (error) {
			console.error(error);
		} finally {
			if (result) console.error("SMOKE FAILED");
			win.close();
		}
	});
});
setTimeout(() => {
	console.error("Smoke timeout");
	app.quit();
}, 22000).unref();
import(pathToFileURL(path.join(base, "main/index.js")).href).catch((error) => {
	console.error(error);
	app.quit();
});
