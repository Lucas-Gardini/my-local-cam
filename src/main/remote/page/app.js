import { VideoRTC } from "/video-rtc.js";

const view = document.getElementById("view");
let shown = ""; // what is on screen, so polling doesn't restart the videos
let cameras = [];
let selected = null;
let notice = "";

function element(tag, props, ...children) {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children);
	return node;
}

class RemoteCamera extends VideoRTC {
	oninit() {
		this.mode = "mse,mjpeg";
		super.oninit();
		this.video.controls = false;
		this.video.muted = true;
		this.failures = 0;
		this.video.addEventListener("playing", () => {
			this.failures = 0;
			this.report("");
		});
		// Runs along with the reconnection of VideoRTC. Repeated failures are the video, not the network.
		this.video.addEventListener("error", () => {
			this.failures++;
			this.report("Reconectando…");
		});
	}
	report(text) {
		const refused = text && this.failures > 2;
		if (this.status)
			this.status.textContent = refused ? "Este aparelho não conseguiu abrir o vídeo desta câmera." : text;
	}
	onopen() {
		const modes = super.onopen();
		const start = this.onmessage.mjpeg;
		// go2rtc answers with an error when the browser can't play the camera's format.
		this.onmessage.mjpeg = (message) => {
			if (message.type === "error")
				this.report(
					/codec/i.test(message.value)
						? "Este navegador não abre o formato desta câmera."
						: "Câmera sem sinal.",
				);
			if (start) start(message);
		};
		return modes;
	}
	onclose() {
		this.report("Reconectando…");
		return super.onclose();
	}
	onmjpeg() {
		super.onmjpeg();
		const render = this.ondata;
		this.ondata = (data) => {
			this.report("");
			render(data);
		};
	}
}
customElements.define("remote-camera", RemoteCamera);

/** Same turn and mirror as in the app. On its side, the video takes the height of the frame as its width. */
function place(node, { rotation, mirrored }) {
	if (!rotation && !mirrored) return;
	const turned = rotation % 180 !== 0;
	node.classList.add("placed");
	node.style.transform = `translate(-50%, -50%) scaleX(${mirrored ? -1 : 1}) rotate(${rotation}deg)`;
	const fit = () => {
		const frame = node.parentElement;
		if (!frame) return;
		node.style.width = `${turned ? frame.clientHeight : frame.clientWidth}px`;
		node.style.height = `${turned ? frame.clientWidth : frame.clientHeight}px`;
	};
	requestAnimationFrame(() => {
		fit();
		// Old TV browsers do not have it, and there the frame does not change size either.
		if (window.ResizeObserver && node.parentElement) new ResizeObserver(fit).observe(node.parentElement);
	});
}

function player(camera, high) {
	const status = element("span", { className: "status", textContent: "Conectando…" });
	const video = document.createElement("remote-camera");
	video.status = status;
	place(video, camera);
	const quality = high ? "&quality=high" : "";
	video.src = `/ws?camera=${encodeURIComponent(camera.id)}${quality}`;
	return { video, status };
}

function show(key, build) {
	if (shown === key) return;
	shown = key;
	view.replaceChildren(build());
	const first = view.querySelector("input,button");
	if (first) first.focus({ preventScroll: true });
}

function message(title, text) {
	show(title + text, () =>
		element("div", { className: "message" }, element("h1", { textContent: title }), element("p", { textContent: text })),
	);
}

function pairing() {
	show(`pair${notice}`, () => {
		const input = element("input", { maxLength: 12, autocomplete: "off", ariaLabel: "Código de acesso" });
		const form = element(
			"form",
			{ className: "message" },
			element("h1", { textContent: "Conectar este aparelho" }),
			element("p", {
				textContent: "No computador, abra MyLocalCam → Ajustes → Acesso por outros aparelhos e gere um código.",
			}),
			input,
			element("button", { className: "primary", textContent: "Conectar" }),
			element("p", { className: "error", textContent: notice }),
		);
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			if (input.value.trim()) redeem(input.value);
		});
		return form;
	});
}

function grid() {
	show(`grid${JSON.stringify(cameras)}`, () =>
		element(
			"div",
			{ className: "grid" },
			...cameras.map((camera) => {
				const { video, status } = player(camera, false);
				const tile = element(
					"button",
					{ className: "camera", type: "button", ariaLabel: `Ampliar ${camera.name}` },
					video,
					status,
					element("span", { className: "name", textContent: camera.name }),
				);
				tile.addEventListener("click", () => {
					selected = { id: camera.id, high: false };
					history.pushState(null, "");
					render();
				});
				return tile;
			}),
		),
	);
}

function single(camera) {
	show(`one${JSON.stringify([camera, selected.high])}`, () => {
		const { video, status } = player(camera, selected.high);
		const box = element("div", { className: "single" });
		const button = (textContent, ariaLabel, run) => {
			const node = element("button", { type: "button", textContent, ariaLabel });
			node.addEventListener("click", () => run(node));
			return node;
		};
		const back = button("← Voltar", "Voltar para todas as câmeras", () => history.back());
		back.className = "back";
		const frame = element(
			"div",
			{ className: "camera" },
			video,
			status,
			element("span", { className: "name", textContent: camera.name }),
			back,
			element(
				"div",
				{ className: "controls" },
				button("Som", "Ligar ou desligar o som", (node) => {
					video.video.muted = !video.video.muted;
					node.textContent = video.video.muted ? "Som" : "Mudo";
				}),
				button(selected.high ? "HD" : "SD", "Trocar a qualidade", () => {
					selected = { id: camera.id, high: !selected.high };
					render();
				}),
				button("Tela cheia", "Tela cheia", () => {
					if (document.fullscreenElement) document.exitFullscreen();
					else if (box.requestFullscreen) box.requestFullscreen().catch(() => {});
					else if (video.video.webkitEnterFullscreen) video.video.webkitEnterFullscreen();
				}),
			),
		);
		box.append(frame);
		return box;
	});
}

function render() {
	const camera = selected && cameras.find((entry) => entry.id === selected.id);
	if (camera) single(camera);
	else if (cameras.length) grid();
	else message("Nenhuma câmera liberada", "Escolha as câmeras em Ajustes, no computador.");
}

async function refresh() {
	let response;
	try {
		response = await fetch("/api/state");
	} catch {
		message(
			"Sem contato com o computador",
			"Ele pode estar desligado, suspenso, fora da rede ou com o MyLocalCam fechado. Tentando de novo…",
		);
		return;
	}
	if (response.status === 401) return pairing();
	if (!response.ok) return;
	const state = await response.json();
	cameras = state.cameras;
	if (state.locked) message("MyLocalCam bloqueado", "Desbloqueie o app no computador para ver as câmeras.");
	else render();
}

async function redeem(code) {
	try {
		const response = await fetch("/api/pair", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ code }),
		});
		notice = response.ok ? "" : "Código inválido ou vencido. Gere outro no computador.";
	} catch {
		notice = "Sem contato com o computador.";
	}
	await refresh();
}

addEventListener("popstate", () => {
	selected = null;
	render();
});
// TV remotes only send arrows and Enter.
addEventListener("keydown", (event) => {
	const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
	if (event.key === "Escape" && selected) history.back();
	if (!step || event.target.tagName === "INPUT") return;
	const items = [...view.querySelectorAll("button")];
	if (!items.length) return;
	event.preventDefault();
	items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
});

const code = decodeURIComponent(location.hash.slice(1));
if (code) {
	history.replaceState(null, "", "/");
	await redeem(code);
} else await refresh();
setInterval(() => {
	if (!document.hidden) refresh();
}, 5000);
