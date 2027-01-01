import { VideoRTC } from "/video-rtc.js";
import { button, element } from "/dom.js";
import { openReplay } from "/replay.js";
import { t } from "/text.js";
import { arrange, neighbor, panZoom, swipe, zoomPicture } from "/view.js";

const view = document.getElementById("view");
let shown = ""; // what is on screen, so polling doesn't restart the videos
let cameras = [];
let layouts = [];
let selected = null;
let notice = "";
/** Whether this device may see what was recorded. */
let recordings = false;
/** Ends what the screen had open. */
let leave = null;
/** Whether the cameras are on screen, and not a message. */
let watching = false;
let zoomed = false;

/** Kept in this device. Some browsers refuse to store. */
const saved = {
	read(key) {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	write(key, value) {
		try {
			localStorage.setItem(key, value);
		} catch {}
	},
};
let layoutId = saved.read("layout") ?? "";
const PACES = [0, 10, 30, 60];
let pace = PACES.includes(Number(saved.read("pace"))) ? Number(saved.read("pace")) : 0;
let lastChange = Date.now();
const layout = () => layouts.find((entry) => entry.id === layoutId);
/** In the order they appear on screen. */
function visible() {
	const chosen = layout();
	if (!chosen) return cameras;
	return arrange(chosen.tiles).tiles.map((tile) => cameras.find((camera) => camera.id === tile.camera)).filter(Boolean);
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
			this.report(t("Reconectando…"));
		});
	}
	report(text) {
		const refused = text && this.failures > 2;
		if (this.status)
			this.status.textContent = refused ? t("Este aparelho não conseguiu abrir o vídeo desta câmera.") : text;
	}
	onopen() {
		const modes = super.onopen();
		const start = this.onmessage.mjpeg;
		// go2rtc answers with an error when the browser can't play the camera's format.
		this.onmessage.mjpeg = (message) => {
			if (message.type === "error")
				this.report(
					/codec/i.test(message.value)
						? t("Este navegador não abre o formato desta câmera.")
						: t("Câmera sem sinal."),
				);
			if (start) start(message);
		};
		return modes;
	}
	onclose() {
		this.report(t("Reconectando…"));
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
	const status = element("span", { className: "status", textContent: t("Conectando…") });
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
	if (leave) leave();
	leave = null;
	view.replaceChildren(build());
	const first = view.querySelector("input,button.camera") ?? view.querySelector("button");
	if (first) first.focus({ preventScroll: true });
}

function message(title, text) {
	watching = false;
	show(title + text, () =>
		element("div", { className: "message" }, element("h1", { textContent: title }), element("p", { textContent: text })),
	);
}

function pairing() {
	watching = false;
	show(`pair${notice}`, () => {
		const input = element("input", { maxLength: 12, autocomplete: "off", ariaLabel: t("Código de acesso") });
		const form = element(
			"form",
			{ className: "message" },
			element("h1", { textContent: t("Conectar este aparelho") }),
			element("p", {
				textContent: t("No computador, abra MyLocalCam → Ajustes → Acesso por outros aparelhos e gere um código."),
			}),
			input,
			element("button", { className: "primary", textContent: t("Conectar") }),
			element("p", { className: "error", textContent: notice }),
		);
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			if (input.value.trim()) redeem(input.value);
		});
		return form;
	});
}

/** The text changes in place: building the screen again would restart the videos. */
function paceButton(what) {
	const text = () => (pace ? t("Rodar: {0} s", pace) : t("Rodar: não"));
	return button(text(), t(what === "layout" ? "Trocar de layout sozinho" : "Trocar de câmera sozinho"), (node) => {
		pace = PACES[(PACES.indexOf(pace) + 1) % PACES.length];
		saved.write("pace", pace);
		node.textContent = text();
	});
}
function openLayout(id) {
	layoutId = id;
	saved.write("layout", id);
	render();
}

function grid() {
	const chosen = layout();
	show(`grid${JSON.stringify([cameras, chosen, layouts.map((entry) => entry.id)])}`, () => {
		const places = chosen && arrange(chosen.tiles);
		const wall = element(
			"div",
			{ className: places ? "wall" : "grid" },
			...visible().map((camera) => {
				const { video, status } = player(camera, false);
				const tile = element(
					"button",
					{ className: "camera", type: "button", ariaLabel: t("Ampliar {0}", camera.name) },
					video,
					status,
					element("span", { className: "name", textContent: camera.name }),
				);
				const place = places?.tiles.find((entry) => entry.camera === camera.id);
				if (place)
					tile.style.setProperty(
						"--area",
						`${place.y + 1} / ${place.x + 1} / span ${place.height} / span ${place.width}`,
					);
				tile.addEventListener("click", () => {
					selected = { id: camera.id, high: false };
					history.pushState(null, "");
					render();
				});
				return tile;
			}),
		);
		if (places) {
			wall.style.setProperty("--columns", places.columns);
			wall.style.setProperty("--rows", places.rows);
		}
		if (!layouts.length) return wall;
		const bar = element(
			"div",
			{ className: "bar" },
			button(chosen?.name ?? t("Todas as câmeras"), t("Trocar de layout"), () => {
				const ids = ["", ...layouts.map((entry) => entry.id)];
				openLayout(neighbor(ids, chosen ? layoutId : "", 1));
			}),
		);
		if (layouts.length > 1) bar.append(paceButton("layout"));
		return element("div", { className: places ? "screen fit" : "screen" }, bar, wall);
	});
}

/** The next camera of the layout, without another step in the history. */
function goTo(step) {
	const list = visible().map((camera) => camera.id);
	if (list.length < 2) return;
	selected = { id: neighbor(list, selected.id, step), high: selected.high };
	render();
}

/** Two fingers zoom, one moves the picture. Without zoom, one finger to the side changes the camera. */
function gestures(frame, picture) {
	const none = { scale: 1, x: 0, y: 0 };
	const fingers = new Map();
	let current = none;
	let start = null;
	let lastTap = 0;
	const size = () => ({ width: frame.clientWidth, height: frame.clientHeight });
	const point = (event) => {
		const box = frame.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	};
	function set(next) {
		current = next;
		zoomed = next.scale > 1;
		picture.style.transform = zoomed ? `translate(${next.x}px, ${next.y}px) scale(${next.scale})` : "";
	}
	const spread = () => {
		const [a, b] = [...fingers.values()];
		return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
	};
	frame.addEventListener("pointerdown", (event) => {
		if (event.target.closest("button")) return;
		fingers.set(event.pointerId, point(event));
		frame.setPointerCapture(event.pointerId);
		start = fingers.size === 1 ? point(event) : null;
	});
	frame.addEventListener("pointermove", (event) => {
		const old = fingers.get(event.pointerId);
		if (!old) return;
		const now = point(event);
		if (fingers.size === 1) {
			fingers.set(event.pointerId, now);
			if (zoomed) set(panZoom(current, now.x - old.x, now.y - old.y, size()));
			return;
		}
		const before = spread();
		fingers.set(event.pointerId, now);
		const after = spread();
		const moved = panZoom(current, after.x - before.x, after.y - before.y, size());
		set(zoomPicture(moved, after.distance / (before.distance || 1), after, size()));
	});
	const release = (event) => {
		if (!fingers.delete(event.pointerId) || !start || event.type === "pointercancel") return;
		const end = point(event);
		const [dx, dy] = [end.x - start.x, end.y - start.y];
		start = null;
		if (Math.hypot(dx, dy) < 10) {
			const now = Date.now();
			if (now - lastTap < 300) set(zoomed ? none : zoomPicture(none, 2.5, end, size()));
			lastTap = now;
		} else if (!zoomed && swipe(dx, dy)) goTo(swipe(dx, dy));
	};
	frame.addEventListener("pointerup", release);
	frame.addEventListener("pointercancel", release);
	frame.addEventListener(
		"wheel",
		(event) => {
			event.preventDefault();
			set(zoomPicture(current, Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.002), point(event), size()));
		},
		{ passive: false },
	);
	// Turning the phone changes the size, and the picture could end up outside.
	if (window.ResizeObserver) new ResizeObserver(() => set(panZoom(current, 0, 0, size()))).observe(frame);
}

/** iPhones only open the video itself. */
function fullscreen(video) {
	if (document.fullscreenElement) document.exitFullscreen();
	else if (view.requestFullscreen) view.requestFullscreen().catch(() => {});
	else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
}

function replay(camera) {
	show(`replay${JSON.stringify(camera)}`, () => {
		const { node, close } = openReplay(camera, selected.replay, { turn: place, back: () => history.back(), fullscreen });
		leave = close;
		return node;
	});
}

function single(camera) {
	show(`one${JSON.stringify([camera, selected.high, visible().length > 1, recordings])}`, () => {
		zoomed = false;
		const { video, status } = player(camera, selected.high);
		const box = element("div", { className: "single" });
		const many = visible().length > 1;
		const picture = element("div", { className: "picture" }, video);
		const controls = element(
			"div",
			{ className: "controls" },
			button(t("Som"), t("Ligar ou desligar o som"), (node) => {
				video.video.muted = !video.video.muted;
				node.textContent = video.video.muted ? t("Som") : t("Mudo");
			}),
			button(selected.high ? "HD" : "SD", t("Trocar a qualidade"), () => {
				selected = { id: camera.id, high: !selected.high };
				render();
			}),
			button(t("Tela cheia"), t("Tela cheia"), () => fullscreen(video.video)),
		);
		if (recordings)
			controls.prepend(
				button(t("Gravações"), t("Ver o que foi gravado"), () => {
					selected = { ...selected, replay: {} };
					history.pushState(null, "");
					render();
				}),
			);
		if (many)
			controls.prepend(
				button("‹", t("Câmera anterior"), () => goTo(-1), "step"),
				button("›", t("Próxima câmera"), () => goTo(1), "step"),
				paceButton("camera"),
			);
		const frame = element(
			"div",
			{ className: "camera" },
			picture,
			status,
			element("span", { className: "name", textContent: camera.name }),
			button(t("← Voltar"), t("Voltar para todas as câmeras"), () => history.back(), "back"),
			controls,
		);
		gestures(frame, picture);
		box.append(frame);
		return box;
	});
}

function render() {
	watching = true;
	lastChange = Date.now();
	draw();
}
function draw() {
	const camera = selected && cameras.find((entry) => entry.id === selected.id);
	if (camera && selected.replay && recordings) replay(camera);
	else if (camera) single(camera);
	else if (cameras.length) grid();
	else message(t("Nenhuma câmera liberada"), t("Escolha as câmeras em Ajustes, no computador."));
}

const strip = document.getElementById("warnings");
function describe({ kind, name, stopped, reason }) {
	if (kind === "disk") return t("O disco {0} não está em uso: foi retirado ou falhou.", name);
	if (kind === "disk-full" && stopped) return t("O disco {0} encheu, e nada nele pode ser apagado.", name);
	if (kind === "disk-full") return t("O disco {0} está quase cheio, e nada nele pode ser apagado.", name);
	if (reason === "no-disk") return t("{0} não está gravando: nenhum disco disponível.", name);
	if (reason === "authentication") return t("{0} não está gravando: a câmera recusou a senha.", name);
	if (reason === "timeout") return t("{0} não está gravando: a câmera parou de responder.", name);
	if (reason === "unsupported-codec") return t("{0} não está gravando: o formato de vídeo não é aceito.", name);
	return t("{0} não está gravando.", name);
}
/** What stopped recording in the server. */
function warn(list) {
	const text = list.map(describe).join(" ");
	if (strip.textContent === text) return;
	strip.textContent = text;
	strip.hidden = !text;
}

async function refresh() {
	let response;
	try {
		response = await fetch("/api/state");
	} catch {
		message(
			t("Sem contato com o computador"),
			t("Ele pode estar desligado, suspenso, fora da rede ou com o MyLocalCam fechado. Tentando de novo…"),
		);
		return;
	}
	if (response.status === 401) {
		warn([]);
		return pairing();
	}
	if (!response.ok) return;
	const state = await response.json();
	cameras = state.cameras;
	layouts = state.layouts;
	recordings = !!state.recordings;
	warn(state.locked ? [] : (state.warnings ?? []));
	if (state.locked) return message(t("MyLocalCam bloqueado"), t("Desbloqueie o app no computador para ver as câmeras."));
	watching = true;
	draw();
}

async function redeem(code) {
	try {
		const response = await fetch("/api/pair", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ code }),
		});
		notice = response.ok ? "" : t("Código inválido ou vencido. Gere outro no computador.");
	} catch {
		notice = t("Sem contato com o computador.");
	}
	await refresh();
}

addEventListener("popstate", () => {
	// From the recordings back to the camera, and from it to all of them.
	selected = selected?.replay ? { ...selected, replay: undefined } : null;
	render();
});
// TV remotes only send arrows and Enter.
addEventListener("keydown", (event) => {
	lastChange = Date.now();
	if (event.key === "Escape" && selected) history.back();
	if (event.target.tagName === "INPUT") return;
	const side = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
	const step = side ?? { ArrowDown: 1, ArrowUp: -1 }[event.key];
	if (!step) return;
	event.preventDefault();
	if (side && selected && !selected.replay && watching && visible().length > 1) return goTo(side);
	const items = [...view.querySelectorAll("button, .timeline")].filter((item) => item.getClientRects().length && !item.disabled);
	if (items.length) items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
});
addEventListener("pointerdown", () => {
	lastChange = Date.now();
});
setInterval(() => {
	if (!pace || !watching || zoomed || selected?.replay || document.hidden || Date.now() - lastChange < pace * 1000) return;
	if (selected) goTo(1);
	else if (layouts.length > 1) openLayout(neighbor(layouts.map((entry) => entry.id), layoutId, 1));
	lastChange = Date.now();
}, 1000);

const code = decodeURIComponent(location.hash.slice(1));
if (code) {
	history.replaceState(null, "", "/");
	await redeem(code);
} else await refresh();
setInterval(() => {
	if (!document.hidden) refresh();
}, 5000);
