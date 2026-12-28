// What a person does in the app, through the screen. `run` evaluates code in the page, so the same
// steps serve the build (smoke.cjs) and the installed app (installed.cjs).
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");

const NAME = "Câmera de teste";
const text = JSON.stringify;

async function until(run, code, message, limit = 10_000) {
	for (const start = Date.now(); Date.now() - start < limit; await wait(150))
		if (await run(code).catch(() => false)) return;
	const shown = await run("document.body.innerText").catch(() => "página indisponível");
	assert.fail(`${message}\nNa tela: ${shown}`);
}
const button = (label) =>
	`[...document.querySelectorAll("button")].find(b => !b.disabled && (b.title === ${text(label)} || b.textContent.trim() === ${text(label)}))`;
async function click(run, label) {
	await until(run, `Boolean(${button(label)})`, `Botão ausente: ${label}`);
	await run(`${button(label)}.click()`);
	await wait(150);
}
/** Types the way React expects to hear about it. */
async function fill(run, selector, value) {
	await until(run, `Boolean(document.querySelector(${text(selector)}))`, `Campo ausente: ${selector}`);
	await run(`{
		const field = document.querySelector(${text(selector)})
		const type = field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
		Object.getOwnPropertyDescriptor(type.prototype, "value").set.call(field, ${text(value)})
		field.dispatchEvent(new Event(type === HTMLSelectElement ? "change" : "input", { bubbles: true }))
	}`);
	await wait(100);
}

/** The questions of the first opening. Linux can't hide windows from a capture, so it does not ask. */
async function answerUpdates(run, label, capture = "Continuar mostrando") {
	await click(run, label);
	if (process.platform !== "linux") await click(run, capture);
	await until(run, `!document.querySelector("dialog[open]")`, "As perguntas da primeira abertura não fecharam");
}

/** From the empty screen to the live picture, without opening the layout editor. */
async function registerCamera(run, url) {
	await click(run, "Ao vivo");
	await until(run, `Boolean(${button("Buscar câmeras")})`, "A tela vazia não oferece a busca");
	await click(run, "Adicionar manualmente");
	await fill(run, "#camera-name", NAME);
	await fill(run, "#camera-low", url);
	await fill(run, "#camera-high", url);
	await click(run, "Adicionar câmera");
	await until(run, `document.querySelector("aside li button")?.innerText.includes(${text(NAME)})`, "A câmera não entrou na lista");
	await click(run, "Ao vivo");
}

const played = `(document.querySelector(".camera-card video")?.getVideoPlaybackQuality().totalVideoFrames ?? 0)`;
/** New images keep arriving, with the size of the test clip. */
async function seeVideo(run, limit = 20_000) {
	await until(run, `document.querySelector(".camera-card video")?.videoWidth === 320 && ${played} > 0`, "A câmera não mostrou vídeo", limit);
	// The count starts over when the player changes from one kind of connection to another.
	let last = await run(played);
	for (let moving = 0, i = 0; moving < 4; i++) {
		assert.ok(i < 25, "O vídeo parou");
		await wait(400);
		const now = await run(played);
		moving = now > last ? moving + 1 : 0;
		last = now;
	}
	await until(run, `document.querySelector(".camera-card").innerText.includes("AO VIVO")`, "A câmera não aparece como ao vivo");
}

async function definePassword(run, password) {
	await click(run, "Configurações");
	await fill(run, '[placeholder="Crie uma senha"]', password);
	await fill(run, '[placeholder="Confirmar nova senha"]', password);
	await click(run, "Definir senha");
	await until(run, "myLocalCam.settings.getPreferences().then(p => p.hasUnlockPassword)", "A senha não foi salva");
}

/** Locked: nothing on screen or behind it. Only the right password opens. */
async function unlockByScreen(run, password) {
	await until(run, `Boolean(document.querySelector('[placeholder="Senha"]'))`, "A tela de bloqueio não apareceu");
	assert.equal(await run(`Boolean(document.querySelector("video, .camera-card"))`), false, "Há vídeo com o app bloqueado");
	assert.equal(await run("myLocalCam.cameras.list().then(() => false, () => true)"), true, "Bloqueado entrega as câmeras");
	await fill(run, '[placeholder="Senha"]', `${password}-errada`);
	await click(run, "Desbloquear");
	await until(run, `document.body.innerText.includes("Senha incorreta")`, "A senha errada não foi recusada");
	assert.equal(await run("myLocalCam.session.state().then(s => s.locked)"), true);
	await fill(run, '[placeholder="Senha"]', password);
	await click(run, "Desbloquear");
	await until(run, `Boolean(document.querySelector("[aria-current=page]"))`, "A senha certa não desbloqueou");
}

const locked = "myLocalCam.session.state().then(s => s.locked)";

/** The button, the shortcut and the wait after wrong passwords. */
async function lockByHand(run, password) {
	await click(run, "Bloquear agora (Ctrl+Shift+L)");
	await unlockByScreen(run, password);
	await run(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyL", key: "L", ctrlKey: true, shiftKey: true }))`);
	await until(run, locked, "O atalho não bloqueou");
	for (let i = 0; i < 3; i++) {
		await fill(run, '[placeholder="Senha"]', "errada");
		await click(run, "Desbloquear");
		if (i < 2) await until(run, `document.body.innerText.includes("Senha incorreta")`, "A senha errada não foi recusada");
	}
	await until(run, `document.body.innerText.includes("Tente de novo em") && document.querySelector('[placeholder="Senha"]').disabled`, "A tela não fez esperar");
	const early = await run(`myLocalCam.settings.verifyUnlockPassword(${text(password)})`);
	assert.equal(early.ok, false, "A espera aceitou uma senha");
	assert.ok(early.waitMs > 0 && early.waitMs <= 5000);
	await until(run, `!document.querySelector('[placeholder="Senha"]').disabled`, "A espera não terminou");
	await fill(run, '[placeholder="Senha"]', password);
	await click(run, "Desbloquear");
	await until(run, `Boolean(document.querySelector("[aria-current=page]"))`, "A senha certa não desbloqueou depois da espera");
}

async function removeCamera(run) {
	await click(run, "Câmeras");
	await until(run, `Boolean(document.querySelector("aside li button"))`, "A lista de câmeras está vazia");
	await run(`[...document.querySelectorAll("aside li button")].find(b => b.innerText.includes(${text(NAME)})).click()`);
	await click(run, "Remover");
	await until(run, `document.body.innerText.includes("Nenhuma câmera cadastrada ainda")`, "A câmera não saiu da lista");
	assert.deepEqual(await run("myLocalCam.layouts.list().then(l => l.flatMap(x => x.tiles))"), [], "A câmera ficou no layout");
	await click(run, "Ao vivo");
	assert.equal(await run(`Boolean(document.querySelector("video"))`), false, "O vídeo continua aberto");
}

/** Less than the 15 s a player waits after a failed attempt: unlocking must not cost one. */
const AFTER_UNLOCK = 13_000;

module.exports = { AFTER_UNLOCK, answerUpdates, fill, until, lockByHand, registerCamera, seeVideo, definePassword, unlockByScreen, removeCamera };
