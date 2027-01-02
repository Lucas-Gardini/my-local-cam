import { button, element } from "/dom.js";
import { createReplay } from "/saved-player.js";
import { t } from "/text.js";
import * as line from "/timeline.js";
import { clock, createPatience, dayOf, shiftDay } from "/view.js";

const DAY = 86400;
const STEPS = [-600, -60, -10, 10, 60, 600];
const JUST_NOW = 120000;
const REFRESH = 20000;
/** Most TVs decode one video at a time. */
export const isTv = /TV|Tizen|Web0S|BRAVIA|CrKey/i.test(navigator.userAgent);

async function ask(camera, day, cut) {
	const query = new URLSearchParams({ camera, dia: day, ...(cut && { agora: "1" }) });
	const response = await fetch(`/api/gravacoes?${query}`);
	if (!response.ok) throw new Error(String(response.status));
	return response.json();
}
const stepName = (step) => `${step > 0 ? "+" : "−"}${Math.abs(step) >= 60 ? `${Math.abs(step) / 60} min` : `${Math.abs(step)} s`}`;

/**
 * What the server recorded of one camera. `memory` keeps the day, the time and the zoom for when the page
 * draws this screen again. `turn` applies the position of the picture, and `full` says whether others hold every place.
 */
export function openReplay(camera, memory, { turn, back, fullscreen, full }) {
	const videos = [0, 1].map(() => element("video", { muted: true, playsInline: true }));
	const picture = element("div", { className: "videos" }, ...videos);
	// A finger held on it would offer to save the video.
	picture.addEventListener("contextmenu", (event) => event.preventDefault());
	const status = element("span", { className: "status", role: "status" });
	const track = element("div", { className: "track" });
	const needle = element("span", { className: "needle", hidden: true });
	const timeline = element("div", { className: "timeline", tabIndex: 0, role: "slider", ariaLabel: t("Horário") }, track, needle);
	timeline.setAttribute("aria-valuemin", "0");
	timeline.setAttribute("aria-valuemax", String(DAY));
	const hours = element("div", { className: "hours", ariaHidden: "true" });
	const summary = element("span", { className: "summary" });
	const time = element("span", { className: "time", textContent: "--:--:--" });
	const date = element("span", { className: "date" });
	let state = null;

	const replay = createReplay({
		videos,
		address: ({ file }) => `/gravacao?${new URLSearchParams({ camera: camera.id, arquivo: file })}`,
		read: (day) => ask(camera.id, day),
		cut: () => ask(camera.id, memory.day, true),
		ahead: !isTv,
		onChange(next) {
			state = next;
			draw();
		},
	});
	const seconds = () => (state?.player && state.day ? (state.player.at - state.day.start) / 1000 : null);
	const go = (at) => state?.day && replay.play(state.day.start + Math.max(0, Math.round(at * 1000)));

	const toggle = button("▶", t("Continuar"), () => replay.toggle());
	const sound = button(t("Som"), t("Ligar ou desligar o som"), () => replay.mute(!state?.player?.muted));
	const steps = STEPS.map((step) => button(stepName(step), stepName(step), () => seconds() !== null && go(seconds() + step)));
	const recent = button(t("Há 2 minutos"), t("Há 2 minutos"), () => replay.play(Math.max(state.day.start, Math.round(replay.now() - JUST_NOW))));
	/** `memory.view` is null while the timeline goes along with what was recorded. */
	const view = () => memory.view ?? line.fit(periods, seconds());
	function look(next) {
		memory.view = next;
		if (state) draw();
	}
	const approach = (factor) => look(line.zoom(view(), factor, line.focusOf(view(), periods, seconds())));
	const out = button("−", t("Afastar"), () => approach(2));
	const closer = button("+", t("Aproximar"), () => approach(0.5));
	const whole = button(t("Dia inteiro"), t("Dia inteiro"), () => look(line.isWholeDay(view()) ? null : line.WHOLE_DAY));
	const before = button("‹", t("Dia anterior"), () => change(-1));
	const after = button("›", t("Próximo dia"), () => change(1));

	function open(day) {
		memory.day = day;
		date.textContent = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "2-digit" });
		return replay.load(day);
	}
	function change(step) {
		memory.at = null;
		memory.view = null;
		void open(shiftDay(memory.day, step));
	}
	const patience = createPatience(() => state && draw());
	function notice() {
		const { day, player, busy, problem, failure } = state;
		const slow = patience.stage() === 2;
		if (failure) return t("As gravações não responderam. Tente de novo.");
		if (!day || busy) return slow ? t("Conexão lenta: ainda buscando as gravações…") : t("Buscando as gravações…");
		if (problem === "recording") return t("Esse momento ainda está sendo gravado. Tente de novo em alguns segundos.");
		if (problem) return problem === "nothing" ? t("Não há gravação depois desse horário neste dia.") : t("As gravações não responderam. Tente de novo.");
		if (!day.pieces.length && day.recordingFrom === null) return t("Nenhuma gravação neste dia.");
		if (player?.reason === "format") return t("Este navegador não abre o formato desta câmera.");
		if (player?.status === "failed" && full()) return t("Já há aparelhos demais assistindo. Tente de novo quando um deles parar.");
		if (player?.status === "failed") return t("O vídeo da gravação não abriu.");
		if (player?.status === "ended") return day.recordingFrom !== null ? t("Você chegou ao momento atual.") : t("Fim das gravações deste dia.");
		if (slow && (player?.status === "opening" || player?.waiting)) return t("Conexão lenta: o vídeo gravado vem em HD e ainda está carregando. Ele continua sozinho.");
		if (player?.status === "opening") return t("Abrindo a gravação…");
		if (player?.waiting) return patience.stage() ? t("Carregando o vídeo…") : "";
		return player ? "" : t("Escolha um horário na linha do tempo.");
	}
	/** What was recorded, in seconds of the day, and what is drawn, so that it is not built again at each second. */
	let periods = [];
	let read = null;
	let drawn = "";
	let last = null;
	const measure = () => state && draw();
	function drawTimeline(at) {
		const shown = view();
		const width = timeline.clientWidth || 360;
		const key = [shown.from, shown.to, width, JSON.stringify(periods)].join();
		if (key === drawn) return;
		drawn = key;
		track.replaceChildren(
			...line.draw(periods, shown, width).map((piece) => {
				const node = element("span", {});
				node.style.left = `${piece.left}%`;
				node.style.width = `${piece.width}%`;
				return node;
			}),
		);
		hours.replaceChildren(
			...line.ticks(shown, width).map(({ left, label }) => {
				const node = element("span", { textContent: label });
				node.style.left = `${left}%`;
				return node;
			}),
		);
		const day = line.isWholeDay(shown);
		const only = day && line.isWholeDay(line.fit(periods, at));
		whole.textContent = whole.ariaLabel = day && !only ? t("Só o gravado") : t("Dia inteiro");
		// A disabled button would lose the focus of the remote control.
		whole.setAttribute("aria-disabled", String(only));
		out.setAttribute("aria-disabled", String(day));
		closer.setAttribute("aria-disabled", String(shown.to - shown.from <= 600));
		const text = line.summary(periods);
		summary.textContent = !text ? "" : text.pieces > 1 ? t("Gravado das {0} às {1}, em {2} trechos", text.from, text.to, text.pieces) : t("Gravado das {0} às {1}", text.from, text.to);
	}
	function draw() {
		const { day, player } = state;
		patience.wait(!state.failure && (!day || state.busy || player?.status === "opening" || !!player?.waiting));
		const said = notice();
		if (status.textContent !== said) status.textContent = said;
		if (day !== read) {
			read = day;
			const pieces = day ? [...day.pieces, ...(day.recordingFrom === null ? [] : [{ from: day.recordingFrom, to: replay.now() }])] : [];
			periods = line.periodsOf(
				pieces
					.map(({ from, to }) => ({ from: (Math.max(from, day.start) - day.start) / 1000, to: (Math.min(to, day.end) - day.start) / 1000 }))
					.filter(({ from, to }) => to > from),
			);
		}
		const at = seconds();
		if (at !== null) memory.at = player.at;
		if (memory.view) memory.view = line.follow(memory.view, last, at);
		last = at;
		drawTimeline(at);
		time.textContent = at === null ? "--:--:--" : clock(at);
		needle.hidden = at === null;
		if (at !== null) needle.style.left = `${line.percent(view(), at)}%`;
		timeline.setAttribute("aria-valuenow", String(Math.round(at ?? 0)));
		timeline.setAttribute("aria-valuetext", time.textContent);
		const running = player?.status === "playing" || player?.status === "opening";
		toggle.textContent = running ? "❚❚" : "▶";
		toggle.ariaLabel = running ? t("Pausar") : t("Continuar");
		toggle.disabled = !player;
		for (const node of steps) node.disabled = at === null;
		sound.hidden = !player?.audio;
		sound.textContent = player?.muted === false ? t("Mudo") : t("Som");
		recent.hidden = !day || day.recordingFrom === null || day.day !== day.today;
		before.disabled = !!day?.oldest && memory.day <= day.oldest;
		after.disabled = !day || memory.day >= day.today;
	}
	timeline.addEventListener("click", (event) => {
		const { left, width } = timeline.getBoundingClientRect();
		void go(line.timeAt(view(), (event.clientX - left) / width));
	});
	timeline.addEventListener("keydown", (event) => {
		const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (!side) return;
		const step = side * line.arrowStep(view());
		event.preventDefault();
		event.stopPropagation();
		void go((seconds() ?? (state?.day ? (replay.now() - state.day.start) / 1000 : 0)) + step);
	});

	const release = line.bindGestures(timeline, { view, change: look });
	addEventListener("resize", measure);

	turn(picture, camera);
	const node = element(
		"div",
		{ className: "replay" },
		element("div", { className: "stage" }, picture, status),
		element(
			"div",
			{ className: "panel" },
			element("div", { className: "row" }, button(t("← Voltar"), t("Voltar ao vivo"), back), element("strong", { textContent: camera.name }), element("div", { className: "days" }, before, date, after)),
			element("div", { className: "row" }, summary, out, closer, whole),
			timeline,
			hours,
			element("div", { className: "row" }, toggle, time, ...steps, recent, sound, button(t("Tela cheia"), t("Tela cheia"), () => fullscreen(videos.find((video) => video.style.visibility === "visible") ?? videos[0]))),
		),
	);
	const timer = setInterval(() => {
		if (!document.hidden) void replay.refresh();
	}, REFRESH);
	const wanted = memory.at;
	const first = !memory.day;
	// The day belongs to the clock of the server: in a trip, the one of the phone may be another.
	void open(memory.day ?? dayOf(new Date()))
		.then(() => first && state?.day && state.day.today !== memory.day && open(state.day.today))
		.then(() => wanted && replay.play(wanted));
	return {
		node,
		/** What `full` answers has changed. */
		update: measure,
		close() {
			clearInterval(timer);
			patience.wait(false);
			release();
			removeEventListener("resize", measure);
			replay.dispose();
		},
	};
}
