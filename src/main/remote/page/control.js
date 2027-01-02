// Moving the camera on screen and speaking through it, for who has that permission.
import { button, element } from "/dom.js";
import { t } from "/text.js";
import { createHold } from "/view.js";

const SPEED = 0.5;
const ARROWS = [
	["up", "↑", t("Mover para cima"), { x: 0, y: SPEED, zoom: 0 }],
	["left", "←", t("Mover para a esquerda"), { x: -SPEED, y: 0, zoom: 0 }],
	["right", "→", t("Mover para a direita"), { x: SPEED, y: 0, zoom: 0 }],
	["down", "↓", t("Mover para baixo"), { x: 0, y: -SPEED, zoom: 0 }],
];
const ZOOMS = [
	["out", "−", t("Afastar a câmera"), { x: 0, y: 0, zoom: -SPEED }],
	["in", "+", t("Aproximar a câmera"), { x: 0, y: 0, zoom: SPEED }],
];
/** Between two repetitions of a key. Some remotes do not say when it was released. */
const KEY_PAUSE = 1100;
const WAITS = [1000, 2000, 5000, 10_000];
/** Half a second of voice waiting for the network. More would only arrive late. */
const MAX_LATE = 4000;

/** `start` with a finger or a key down, `end` when it goes up, or when nobody can say that it is still down. */
function holdable(node, start, end) {
	let keyTimer;
	node.addEventListener("pointerdown", (event) => {
		if (event.button !== 0 || !event.isPrimary) return;
		event.preventDefault();
		node.focus({ preventScroll: true });
		node.setPointerCapture(event.pointerId);
		start();
	});
	for (const name of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) node.addEventListener(name, () => end());
	node.addEventListener("contextmenu", (event) => event.preventDefault());
	node.addEventListener("keydown", (event) => {
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		clearTimeout(keyTimer);
		keyTimer = setTimeout(end, KEY_PAUSE);
		if (!event.repeat) start();
	});
	node.addEventListener("keyup", (event) => {
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		clearTimeout(keyTimer);
		end();
	});
}

/** The microphone is open only between `start` and `stop`. */
function createVoice({ opened, part, failed }) {
	let current = null;
	function stop() {
		const ending = current;
		current = null;
		for (const track of ending?.stream?.getTracks() ?? []) track.stop();
		ending?.context.close().catch(() => {});
	}
	return {
		stop,
		async start() {
			stop();
			// An iPhone only lets it work if it is born in the touch itself.
			const mine = { context: new AudioContext(), stream: null };
			current = mine;
			try {
				const [stream] = await Promise.all([
					navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }),
					mine.context.audioWorklet.addModule("/microphone.js"),
				]);
				mine.stream = stream;
				// The finger went up while the browser was asking.
				if (current !== mine) return void stream.getTracks().forEach((track) => track.stop());
				stream.getTracks()[0].addEventListener("ended", () => current === mine && failed());
				const { context } = mine;
				const filter = new BiquadFilterNode(context, { type: "lowpass", frequency: 3400 });
				const voice = new AudioWorkletNode(context, "voice", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
				voice.port.onmessage = ({ data }) => current === mine && part(data);
				context.createMediaStreamSource(stream).connect(filter).connect(voice);
				await context.resume();
				if (current === mine) opened();
			} catch (error) {
				if (current !== mine) return mine.stream?.getTracks().forEach((track) => track.stop());
				stop();
				failed(error);
			}
		},
	};
}

/** `video` is silent while somebody speaks, or its sound would go back into the microphone. */
export function openControl(camera, video) {
	const address = `${location.origin.replace(/^http/, "ws")}/control?camera=${encodeURIComponent(camera.id)}`;
	let socket = null;
	let closed = false;
	let tries = 0;
	let again;
	const ready = () => socket?.readyState === WebSocket.OPEN;
	const send = (message) => ready() && socket.send(JSON.stringify(message));

	const notice = element("p", { className: "notice", role: "status" });
	let noticeTimer;
	function tell(text) {
		clearTimeout(noticeTimer);
		notice.textContent = text;
		if (text) noticeTimer = setTimeout(() => tell(""), 6000);
	}

	// Moving.
	const hold = createHold((move, renewal) => {
		if (!move) return send({ type: "stop" });
		// What the network has not taken yet would arrive late.
		if (!renewal || socket?.bufferedAmount === 0) send({ type: "move", move });
	});
	function arrow([place, text, label, move]) {
		const node = element("button", { type: "button", textContent: text, ariaLabel: label, className: `arrow ${place}` });
		holdable(node, () => hold.start(move), hold.release);
		// A screen reader only clicks.
		node.addEventListener("click", (event) => {
			if (event.detail) return;
			hold.start(move);
			hold.release();
		});
		return node;
	}
	const arrows = element("div", { className: "arrows" }, ...ARROWS.map(arrow));
	const zooms = element("div", { className: "zooms" }, ...ZOOMS.map(arrow));
	const places = element("div", { className: "places", role: "group", ariaLabel: t("Posições salvas") });
	const pad = element("div", { className: "pad", role: "group", ariaLabel: t("Mover a câmera"), hidden: true }, places, zooms, arrows);
	const toggle = button(t("Mover"), t("Mostrar os controles de movimento"), () => {
		hold.stop();
		pad.hidden = !pad.hidden;
		toggle.ariaExpanded = String(!pad.hidden);
	});
	toggle.hidden = true;
	toggle.ariaExpanded = "false";
	function showPositions({ home, positions }) {
		const go = (position) => () => {
			hold.stop();
			send({ type: "go", position });
		};
		places.replaceChildren(
			...(home ? [button(t("Início"), t("Ir para a posição inicial"), go(null))] : []),
			...positions.map(({ token, name }) => button(name, t("Ir para {0}", name), go(token))),
		);
	}

	// Speaking.
	let speaking = false;
	let wasMuted = true;
	const talk = element("button", { type: "button", className: "talk", hidden: true });
	function label(text, state = "") {
		talk.textContent = text;
		talk.dataset.state = state;
	}
	label(t("Segure para falar"));
	const voice = createVoice({
		opened: () => (ready() ? send({ type: "talk" }) : quiet()),
		part: (data) => talk.dataset.state === "on" && ready() && socket.bufferedAmount < MAX_LATE && socket.send(data),
		failed(error) {
			quiet();
			tell(error?.name === "NotAllowedError" ? t("O navegador não deixou usar o microfone.") : t("Não foi possível abrir o microfone."));
		},
	});
	function quiet() {
		if (!speaking) return;
		speaking = false;
		voice.stop();
		send({ type: "quiet" });
		if (!wasMuted) video.muted = false;
		label(t("Segure para falar"));
	}
	holdable(
		talk,
		() => {
			if (speaking || !ready()) return;
			speaking = true;
			tell("");
			wasMuted = video.muted;
			if (!wasMuted) video.muted = true;
			label(t("Abrindo…"), "opening");
			void voice.start();
		},
		quiet,
	);
	const WHY = { busy: t("Em uso por outra pessoa."), limit: t("A fala termina após 2 minutos. Segure de novo para continuar."), failed: t("A câmera não aceitou a fala.") };
	function talkIs(state) {
		if (state === "none" || state === "ready") {
			talk.hidden = state === "none" || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode;
		} else if (state === "open") {
			if (speaking) label(t("Falando"), "on");
		} else {
			if (speaking && WHY[state]) tell(WHY[state]);
			quiet();
		}
	}

	function halt() {
		hold.stop();
		quiet();
	}
	const hidden = () => document.hidden && halt();
	addEventListener("blur", halt);
	addEventListener("pagehide", halt);
	document.addEventListener("visibilitychange", hidden);

	function connect() {
		const mine = new WebSocket(address);
		socket = mine;
		mine.onmessage = ({ data }) => {
			tries = 0;
			const message = JSON.parse(data);
			if (message.type === "ptz") {
				toggle.hidden = !message.panTilt && !message.zoom;
				arrows.hidden = !message.panTilt;
				zooms.hidden = !message.zoom;
				if (toggle.hidden) pad.hidden = true;
			} else if (message.type === "positions") showPositions(message);
			else if (message.type === "ptz-failed") {
				hold.stop();
				tell(t("A câmera não aceitou o movimento."));
			} else if (message.type === "talk") talkIs(message.state);
		};
		mine.onclose = () => {
			if (closed || socket !== mine) return;
			halt();
			again = setTimeout(connect, WAITS[Math.min(tries++, WAITS.length - 1)]);
		};
	}
	connect();
	return {
		buttons: [toggle, talk],
		pad,
		notice,
		/** Somebody is using it, and the page must not change cameras by itself. */
		busy: () => speaking || hold.moving(),
		close() {
			halt();
			closed = true;
			clearTimeout(again);
			clearTimeout(noticeTimer);
			removeEventListener("blur", halt);
			removeEventListener("pagehide", halt);
			document.removeEventListener("visibilitychange", hidden);
			socket.close();
		},
	};
}
