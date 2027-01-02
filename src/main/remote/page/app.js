import { VideoRTC, VideoMSE } from "/video-rtc.js";
import { openControl } from "/control.js";
import { createPath, openDirect, openDataVideo } from "/direct.js";
import { ask, button, element, homeLink } from "/dom.js";
import { cleanCode, firstStep, isApple } from "/install.js";
import { isTv, openReplay } from "/replay.js";
import { describeFailure, t } from "/text.js";
import { arrange, holdBack, neighbor, panZoom, swipe, zoomPicture } from "/view.js";

const view = document.getElementById("view");
/** The cameras that left the screen for the enlarged one, still connected, so going back does not open them again. */
const kept = element("div", { id: "kept", inert: true, ariaHidden: "true" });
document.body.append(kept);
/** After this the phone stops spending its data with what nobody sees. */
const KEEP = 2 * 60_000;
/** The server gives nine videos to each device, and the one on screen needs a place. */
const MAX_KEPT = 8;
let shown = ""; // what is on screen, so polling doesn't restart the videos
let cameras = [];
let layouts = [];
let selected = null;
/** What was typed stays after an error. */
let typed = "";
let notice = "";
/** Waiting in the link, until this device uses it. */
let code = cleanCode(location.hash);
/** From the internet it is always HTTPS, and the local network has none. */
const outside = location.protocol === "https:";
const installed = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
/** Whether this device may see what was recorded. */
let recordings = false;
/** Whether this device may move the cameras and speak. */
let control = false;
/** The controls of the camera on screen. */
let acting = null;
/** Whether other devices already hold every place to watch. */
let busy = false;
/** Whether the house answers in its own network. */
let direct = false;
let dataVideo = false;
const path = createPath({ now: Date.now });
/** How long a camera that failed by the short way goes without it. */
const HOLD = 60_000;
/** Videos in a format that only comes through the internet. Asking again each time would delay them. */
const farOnly = new Set();
/** Ends what the screen had open. */
let leave = null;
/** Whether the cameras are on screen, and not a message. */
let watching = false;
let zoomed = false;
/** The recordings on screen. */
let replaying = null;
/** How many times in a row the house did not answer. */
let missed = 0;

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

/** Some seconds of HD. */
const MAX_EARLY = 8 * 1024 * 1024;

class RemoteCamera extends VideoRTC {
	/** The formats go in the address, so the video comes without one more round trip. */
	onconnect() {
		if (!this.isConnected || (this.near && !this.replacing && (this.near.shown || !this.ws))) return false;
		if (!this.near && this.mayGoNear() && path.sure()) {
			this.goNear();
			return false;
		}
		const started = this.openFar();
		if (this.mayGoNear() && !this.near && path.shouldTry()) this.goNear();
		return started;
	}
	openFar() {
		const source = window.ManagedMediaSource ?? window.MediaSource;
		if (source && this.address) {
			const formats = this.codecs((type) => source.isTypeSupported(type));
			this.wsURL = `${this.address}&formats=${encodeURIComponent(formats)}`;
		}
		return super.onconnect();
	}
	mayGoNear() {
		return direct && !this.onlyFar && !farOnly.has(this.address) && Date.now() >= (this.heldUntil ?? 0) && !document.hidden && !this.video.webkitDisplayingFullscreen && !!window.RTCPeerConnection;
	}
	/** Straight through the network of the house. What is on screen only leaves when the other has a picture. */
	goNear() {
		const useData = dataVideo && (window.ManagedMediaSource || window.MediaSource);
		const open = useData ? openDataVideo : openDirect;
		const near = open({
			VideoMSE,
			connected: () => path.worked(),
			formats: useData ? this.codecs(VideoMSE.isTypeSupported) : "",
			address: `${this.address}&path=${useData ? "data" : "direct"}`,
			muted: this.video.muted,
			shown: () => {
				path.worked();
				if (!this.video.muted && !near.sound) {
					this.onlyFar = true;
					return this.closeNear();
				}
				near.video.muted = this.video.muted;
				this.lost = false;
				this.stopFar();
				near.video.classList.add("shown");
				this.report("");
				this.changed?.();
			},
			ended: (reason) => {
				if (reason === "network") path.failed();
				else path.cancel();
				if (reason === "format") farOnly.add(this.address);
				if (reason === "never") this.onlyFar = true;
				if (reason === "camera") this.heldUntil = Date.now() + HOLD;
				if (near.shown) this.replace();
				else {
					this.closeNear();
					if (!this.ws && !this.reconnectTID) this.onconnect();
				}
			},
		});
		this.near = near;
		this.append(near.video);
	}
	/** The last picture stays until the internet brings another. */
	replace() {
		this.replacing = true;
		this.reconnecting();
		this.onconnect();
		this.changed?.();
	}
	closeNear() {
		if (this.near && !this.near.shown) path.cancel();
		this.near?.close();
		this.near = null;
		this.replacing = false;
	}
	stopFar() {
		clearTimeout(this.reconnectTID);
		this.reconnectTID = 0;
		super.ondisconnect();
	}
	ondisconnect() {
		this.closeNear();
		super.ondisconnect();
	}
	/** The one on screen. */
	get screen() {
		return this.near?.shown && !this.replacing ? this.near.video : this.video;
	}
	get muted() {
		return this.screen.muted;
	}
	set muted(value) {
		this.video.muted = value;
		if (!this.near) return;
		this.near.video.muted = value;
		// Most cameras speak in a format that only the other way carries.
		if (!value && this.near.shown && !this.near.sound) {
			this.onlyFar = true;
			this.replace();
		}
	}
	connectedCallback() {
		clearTimeout(this.hiddenTID);
		clearTimeout(this.keptTID);
		this.moving = false;
		super.connectedCallback();
		this.near?.video.play().catch(() => {});
	}
	/** The server has already asked. What came before the player was ready is delivered now. */
	send(value) {
		if (value.type !== "mse" || !this.early) return super.send(value);
		const waiting = this.early;
		this.early = null;
		waiting.release();
	}
	hold() {
		this.early = holdBack(MAX_EARLY);
		const start = this.onmessage.mse;
		this.onmessage.mse = (message) => {
			if (this.early) this.early.add(() => start(message), 0);
			else start(message);
		};
		this.ondata = (data) => {
			// A player that never gets ready must not fill the memory: it starts again.
			if (this.early && !this.early.add(() => this.ondata(data), data.byteLength)) this.ws.close();
		};
	}
	oninit() {
		this.mode = "mse,mjpeg";
		super.oninit();
		this.video.controls = false;
		this.video.muted = true;
		this.failures = 0;
		this.video.addEventListener("playing", () => {
			this.failures = 0;
			this.failure = "";
			if (this.replacing) this.closeNear();
			this.report("");
			this.changed?.();
		});
		// Runs along with the reconnection of VideoRTC. Repeated failures are the video, not the network.
		this.video.addEventListener("error", () => {
			this.failures++;
			this.reconnecting();
		});
	}
	/** Out of the screen for good, the place goes at once to the next video. Only a hidden page waits. */
	disconnectedCallback() {
		if (this.moving) return;
		if (this.isConnected) {
			// The other way has no connection for the original to look at.
			if (this.near) this.hiddenTID = setTimeout(() => this.ondisconnect(), this.DISCONNECT_TIMEOUT);
			return super.disconnectedCallback();
		}
		clearTimeout(this.hiddenTID);
		clearTimeout(this.reconnectTID);
		this.reconnectTID = 0;
		this.ondisconnect();
	}
	/** The browser does not say why it was refused, but the server does. */
	reconnecting() {
		if (busy) this.report(t("Já há aparelhos demais assistindo. Este abre sozinho quando um deles parar."));
		else this.report(this.failure || t("Reconectando…"));
	}
	report(text) {
		const refused = text && this.failures > 2;
		if (this.status)
			this.status.textContent = refused ? t("Este aparelho não conseguiu abrir o vídeo desta câmera.") : text;
	}
	onopen() {
		this.lost = false;
		const modes = super.onopen();
		if (modes.includes("mse")) this.hold();
		const start = this.onmessage.mjpeg;
		// go2rtc answers with an error when the browser can't play the camera's format.
		this.onmessage.mjpeg = (message) => {
			if (message.type === "error" && (!this.near?.shown || this.replacing)) {
				const format = /codec/i.test(message.value);
				// Who refused one way would refuse the other. A browser too old for this format may still take it there.
				if (!format || modes.includes("mse")) {
					this.heldUntil = Date.now() + HOLD;
					this.closeNear();
				}
				// The server in the house counts the refused passwords, and only it may ask again.
				if (outside && !format) {
					this.failure = describeFailure(message.value);
					return this.ws.close();
				}
				this.report(describeFailure(message.value));
			}
			if (start) start(message);
		};
		return modes;
	}
	onclose() {
		this.lost = true;
		this.reconnecting();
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
	const quality = high ? "&quality=high" : "";
	const address = `${location.origin.replace(/^http/, "ws")}/ws?camera=${encodeURIComponent(camera.id)}${quality}`;
	// The same video only changes places: opening it again would take seconds.
	const old = [...document.querySelectorAll("remote-camera")].find((entry) => entry.address === address);
	const status = element("span", { className: "status", textContent: old ? old.status.textContent : t("Conectando…") });
	const video = old ?? document.createElement("remote-camera");
	video.status = status;
	video.changed = null;
	place(video, camera);
	if (old) {
		old.moving = true;
		if (!old.muted) old.muted = true;
		return { video, status };
	}
	video.camera = camera.id;
	video.address = address;
	video.src = address;
	return { video, status };
}

function keep(video) {
	if (video.address.includes("&quality=high") || kept.childElementCount >= MAX_KEPT) return;
	if (!video.muted) video.muted = true;
	video.changed = null;
	video.moving = true;
	kept.append(video);
	video.keptTID = setTimeout(() => video.remove(), KEEP);
}
/** `over`: one camera over the others, which stay connected. Most TVs have no room for that, and turning by itself would never let them go. */
function show(key, build, over = false) {
	if (shown === key) return;
	shown = key;
	if (leave) leave();
	leave = null;
	const next = build();
	if (over && !isTv && !pace) for (const video of view.querySelectorAll("remote-camera")) keep(video);
	view.replaceChildren(next);
	if (!over) kept.replaceChildren();
	const first = view.querySelector("input,button.camera") ?? view.querySelector("button");
	if (first) first.focus({ preventScroll: true });
}

function message(title, text, ...more) {
	watching = false;
	show(title + text, () =>
		element("div", { className: "message" }, element("h1", { textContent: title }), element("p", { textContent: text }), ...more),
	);
}

function pairing() {
	watching = false;
	show("pair", () => {
		const input = element("input", { maxLength: 12, autocomplete: "off", value: typed, ariaLabel: t("Código de acesso") });
		const form = element(
			"form",
			{ className: "message" },
			element("h1", { textContent: t("Conectar este aparelho") }),
			element("p", {
				textContent: outside
					? t("O código é criado em casa, no computador: MyLocalCam → Ajustes → Acesso fora de casa.")
					: t("No computador, abra MyLocalCam → Ajustes → Acesso por outros aparelhos e gere um código."),
			}),
			input,
			element("button", { className: "primary", textContent: t("Conectar") }),
			element("p", { className: "error", role: "alert" }),
		);
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			if (input.value.trim()) redeem(input.value);
		});
		return form;
	});
	const error = view.querySelector(".error");
	if (error.textContent !== notice) error.textContent = notice;
}

/** The code of the link is shown, and not used: the installed app is the one that needs it. */
function installing() {
	watching = false;
	show("install", () => {
		const shownCode = `${code.slice(0, 4)}-${code.slice(4)}`;
		const copy = navigator.clipboard && button(t("Copiar código"), t("Copiar código"), (node) =>
			navigator.clipboard.writeText(shownCode).then(
				() => {
					node.textContent = t("Copiado");
				},
				() => {},
			),
		);
		return element(
			"div",
			{ className: "message" },
			element("h1", { textContent: t("Instale o app neste aparelho") }),
			element(
				"ol",
				{},
				element("li", { textContent: t("Toque em Compartilhar, no navegador.") }),
				element("li", { textContent: t("Escolha Adicionar à Tela de Início.") }),
				element("li", { textContent: t("Abra o MyLocalCam pela Tela de Início e digite este código:") }),
			),
			element("p", { className: "code", textContent: shownCode }),
			...(copy ? [copy] : []),
			button(t("Usar só no navegador"), t("Usar só no navegador"), () => redeem(code), "link"),
		);
	});
}

/** The browser says when the page may be installed, and only then the offer appears. */
const offer = document.getElementById("offer");
let installer = null;
addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	if (saved.read("no-install")) return;
	installer = event;
	offerInstall();
});
function offerInstall() {
	offer.hidden = !installer || !watching;
}
function closeOffer() {
	installer = null;
	offerInstall();
}
offer.append(
	element("span", { textContent: t("Tenha as câmeras na tela inicial deste aparelho.") }),
	button(t("Instalar"), t("Instalar o app"), () => {
		installer?.prompt();
		closeOffer();
	}),
	button(t("Agora não"), t("Não instalar o app"), () => {
		saved.write("no-install", "1");
		closeOffer();
	}),
);
addEventListener("appinstalled", closeOffer);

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
		if (event.target.closest("button, .pad")) return;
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

/** From the internet the live videos do not stay behind it: they would take from it what the house can send. */
function replay(camera) {
	show(`replay${JSON.stringify(camera)}`, () => {
		replaying = openReplay(camera, selected.replay, { turn: place, back: () => history.back(), fullscreen, full: () => busy });
		leave = () => {
			replaying.close();
			replaying = null;
		};
		return replaying.node;
	}, !outside);
}

function single(camera) {
	show(`one${JSON.stringify([camera, selected.high, visible().length > 1, recordings, control])}`, () => {
		zoomed = false;
		const { video, status } = player(camera, selected.high);
		const box = element("div", { className: "single" });
		const many = visible().length > 1;
		const picture = element("div", { className: "picture" }, video);
		const controls = element(
			"div",
			{ className: "controls" },
			button(t("Som"), t("Ligar ou desligar o som"), (node) => {
				video.muted = !video.muted;
				node.textContent = video.muted ? t("Som") : t("Mudo");
			}),
			button(selected.high ? "HD" : "SD", t("Trocar a qualidade"), () => {
				selected = { id: camera.id, high: !selected.high };
				render();
			}),
			button(t("Tela cheia"), t("Tela cheia"), () => fullscreen(video.screen)),
		);
		const way = element("span", { className: "way" });
		video.changed = () => {
			way.textContent = direct ? (video.screen === video.video ? t("Internet") : t("Rede de casa")) : "";
		};
		video.changed();
		if (recordings)
			controls.prepend(
				button(t("Gravações"), t("Ver o que foi gravado"), () => {
					selected = { ...selected, replay: {} };
					history.pushState(null, "");
					render();
				}),
			);
		if (control) {
			const mine = openControl(camera, video);
			acting = mine;
			leave = () => {
				acting = null;
				mine.close();
			};
			controls.prepend(...mine.buttons);
			controls.prepend(mine.pad, mine.notice);
		}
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
			way,
			button(t("← Voltar"), t("Voltar para todas as câmeras"), () => history.back(), "back"),
			controls,
		);
		gestures(frame, picture);
		box.append(frame);
		return box;
	}, true);
}

function render() {
	watching = true;
	lastChange = Date.now();
	draw();
}
function draw() {
	const camera = selected && cameras.find((entry) => entry.id === selected.id);
	for (const video of kept.querySelectorAll("remote-camera")) if (!cameras.some((entry) => entry.id === video.camera)) video.remove();
	// The permission is gone: going back must lead to all the cameras, and not here again.
	if (selected?.replay && !recordings) selected = { ...selected, replay: undefined };
	if (camera && selected.replay) replay(camera);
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
		response = await ask("/api/state");
		// The server in the cloud answers this when the house does not.
		if (response.status >= 500) throw new Error();
		missed = 0;
	} catch {
		// On a slow connection the answer waits behind the recording, which is not a reason to take it away.
		if (outside && replaying && ++missed < 3) return;
		message(
			outside ? t("Sem contato com a casa") : t("Sem contato com o computador"),
			outside
				? t("Este aparelho ou a casa pode estar sem internet. Tentando de novo…")
				: t("Ele pode estar desligado, suspenso, fora da rede ou com o MyLocalCam fechado. Tentando de novo…"),
			...(outside ? homeLink(t("Abrir pela rede de casa")) : []),
		);
		return;
	}
	if (response.status === 401) {
		warn([]);
		const step = firstStep({ apple: isApple(navigator), installed, code, paired: false });
		if (step === "redeem") return redeem(code);
		if (step === "install") installing();
		else pairing();
		return offerInstall();
	}
	if (!response.ok) return;
	forgetCode();
	const state = await response.json();
	cameras = state.cameras;
	layouts = state.layouts;
	recordings = !!state.recordings;
	control = !!state.control;
	busy = !!state.busy;
	direct = outside && !!state.direct;
	dataVideo = !!state.dataVideo;
	if (outside) saved.write("local", state.local ?? "");
	warn(state.locked ? [] : (state.warnings ?? []));
	if (state.locked) return message(t("MyLocalCam bloqueado"), t("Desbloqueie o app no computador para ver as câmeras."));
	watching = true;
	draw();
	replaying?.update();
	for (const video of view.querySelectorAll("remote-camera")) if (video.lost) video.reconnecting();
	offerInstall();
}

/** Used or not, the code of the link does not come back. */
function forgetCode() {
	if (code) history.replaceState(null, "", "/");
	code = "";
}
async function redeem(chosen) {
	typed = chosen;
	forgetCode();
	try {
		const response = await fetch("/api/pair", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ code: chosen }),
		});
		if (response.ok) typed = "";
		if (response.status === 429) notice = t("Muitas tentativas. Espere 10 minutos e tente de novo.");
		else notice = response.ok ? "" : outside ? t("Código inválido ou vencido. Peça outro em casa.") : t("Código inválido ou vencido. Gere outro no computador.");
	} catch {
		notice = outside ? t("Sem contato com a casa.") : t("Sem contato com o computador.");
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
	if (!pace || !watching || zoomed || acting?.busy() || selected?.replay || document.hidden || Date.now() - lastChange < pace * 1000) return;
	if (selected) goTo(1);
	else if (layouts.length > 1) openLayout(neighbor(layouts.map((entry) => entry.id), layoutId, 1));
	lastChange = Date.now();
}, 1000);

if (outside) {
	addEventListener("online", path.networkChanged);
	navigator.connection?.addEventListener?.("change", path.networkChanged);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) path.again();
	});
	setInterval(() => {
		for (const video of document.querySelectorAll("remote-camera"))
			if (video.ws && !video.near && video.mayGoNear() && path.shouldTry()) video.goNear();
	}, 1000);
}
/** The page kept here opens at once. When the house has another one, it comes along and this one opens again. */
function keepUpdated() {
	const { serviceWorker } = navigator;
	const updating = document.getElementById("updating");
	updating.textContent = t("Atualizando o app…");
	// In the first visit there is nothing old on screen.
	let old = !!serviceWorker.controller;
	serviceWorker.addEventListener("controllerchange", () => {
		if (!old) {
			old = true;
			return;
		}
		updating.hidden = false;
		const again = () => {
			// What is being typed is not thrown away.
			if (view.querySelector("input")?.value) setTimeout(again, 1000);
			else location.reload();
		};
		setTimeout(again, 600);
	});
	serviceWorker
		.register("/worker.js")
		.then((registration) => {
			registration.addEventListener("updatefound", () => {
				const { installing } = registration;
				if (!old || !installing) return;
				updating.hidden = false;
				installing.addEventListener("statechange", () => {
					if (installing.state === "redundant") updating.hidden = true;
				});
			});
			document.addEventListener("visibilitychange", () => {
				if (!document.hidden) registration.update().catch(() => {});
			});
		})
		.catch(() => {});
}
if (outside && navigator.serviceWorker) keepUpdated();
if (outside) message(t("Conectando…"), "");
await refresh();
setInterval(() => {
	if (!document.hidden) refresh();
}, 5000);
