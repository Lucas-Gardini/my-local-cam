import { button, element } from "/dom.js";
import { createReplay } from "/saved-player.js";
import { t } from "/text.js";
import { clock, dayOf, shiftDay } from "/view.js";

const DAY = 86400;
const STEPS = [-600, -60, -10, 10, 60, 600];
const JUST_NOW = 120000;
const REFRESH = 20000;
/** Most TVs decode one video at a time. */
const isTv = /TV|Tizen|Web0S|BRAVIA|CrKey/i.test(navigator.userAgent);

async function ask(camera, day, cut) {
	const query = new URLSearchParams({ camera, dia: day, ...(cut && { agora: "1" }) });
	const response = await fetch(`/api/gravacoes?${query}`);
	if (!response.ok) throw new Error(String(response.status));
	return response.json();
}
const stepName = (step) => `${step > 0 ? "+" : "−"}${Math.abs(step) >= 60 ? `${Math.abs(step) / 60} min` : `${Math.abs(step)} s`}`;

/**
 * What the server recorded of one camera. `memory` keeps the day and the time for when the page
 * draws this screen again. `turn` applies the position of the picture.
 */
export function openReplay(camera, memory, { turn, back, fullscreen }) {
	const videos = [0, 1].map(() => element("video", { muted: true, playsInline: true }));
	const picture = element("div", { className: "videos" }, ...videos);
	const status = element("span", { className: "status", role: "status" });
	const track = element("div", { className: "track" });
	const needle = element("span", { className: "needle", hidden: true });
	const timeline = element("div", { className: "timeline", tabIndex: 0, role: "slider", ariaLabel: t("Horário") }, track, needle);
	timeline.setAttribute("aria-valuemin", "0");
	timeline.setAttribute("aria-valuemax", String(DAY));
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
	const before = button("‹", t("Dia anterior"), () => change(-1));
	const after = button("›", t("Próximo dia"), () => change(1));

	function open(day) {
		memory.day = day;
		date.textContent = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "2-digit" });
		return replay.load(day);
	}
	function change(step) {
		memory.at = null;
		void open(shiftDay(memory.day, step));
	}
	function notice() {
		const { day, player, busy, problem, failure } = state;
		if (failure) return t("As gravações não responderam. Tente de novo.");
		if (!day || busy) return t("Buscando as gravações…");
		if (problem === "recording") return t("Esse momento ainda está sendo gravado. Tente de novo em alguns segundos.");
		if (problem) return problem === "nothing" ? t("Não há gravação depois desse horário neste dia.") : t("As gravações não responderam. Tente de novo.");
		if (!day.pieces.length && day.recordingFrom === null) return t("Nenhuma gravação neste dia.");
		if (player?.reason === "format") return t("Este navegador não abre o formato desta câmera.");
		if (player?.status === "failed") return t("O vídeo da gravação não abriu.");
		if (player?.status === "ended") return day.recordingFrom !== null ? t("Você chegou ao momento atual.") : t("Fim das gravações deste dia.");
		if (player?.status === "opening") return t("Abrindo a gravação…");
		return player ? "" : t("Escolha um horário na linha do tempo.");
	}
	/** Which pieces are drawn, so that the timeline is not built again at each second. */
	let drawn = null;
	function draw() {
		const { day, player } = state;
		status.textContent = notice();
		if (day !== drawn) {
			drawn = day;
			const periods = day ? [...day.pieces, ...(day.recordingFrom === null ? [] : [{ from: day.recordingFrom, to: replay.now() }])] : [];
			track.replaceChildren(
				...periods.map(({ from, to }) => {
					const [start, end] = [Math.max(from, day.start), Math.min(to, day.end)].map((at) => (at - day.start) / 1000 / DAY);
					const node = element("span", {});
					node.style.left = `${start * 100}%`;
					node.style.width = `${Math.max(0, end - start) * 100}%`;
					return node;
				}),
			);
		}
		const at = seconds();
		if (at !== null) memory.at = player.at;
		time.textContent = at === null ? "--:--:--" : clock(at);
		needle.hidden = at === null;
		if (at !== null) needle.style.left = `${(at / DAY) * 100}%`;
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
		void go(((event.clientX - left) / width) * DAY);
	});
	timeline.addEventListener("keydown", (event) => {
		const step = { ArrowLeft: -600, ArrowRight: 600 }[event.key];
		if (!step) return;
		event.preventDefault();
		event.stopPropagation();
		void go((seconds() ?? (state?.day ? (replay.now() - state.day.start) / 1000 : 0)) + step);
	});

	turn(picture, camera);
	const node = element(
		"div",
		{ className: "replay" },
		element("div", { className: "stage" }, picture, status),
		element(
			"div",
			{ className: "panel" },
			element("div", { className: "row" }, button(t("← Voltar"), t("Voltar ao vivo"), back), element("strong", { textContent: camera.name }), before, date, after),
			timeline,
			element("div", { className: "hours", ariaHidden: "true" }, ...[0, 6, 12, 18, 24].map((hour) => element("span", { textContent: `${String(hour).padStart(2, "0")}h` }))),
			element("div", { className: "row" }, toggle, time, ...steps, recent, sound, button(t("Tela cheia"), t("Tela cheia"), () => fullscreen(videos.find((video) => video.style.visibility === "visible") ?? videos[0]))),
		),
	);
	const timer = setInterval(() => {
		if (!document.hidden) void replay.refresh();
	}, REFRESH);
	const wanted = memory.at;
	// The day belongs to the clock of the server: the first answer corrects this one.
	void open(memory.day ?? dayOf(new Date())).then(() => wanted && replay.play(wanted));
	return {
		node,
		close() {
			clearInterval(timer);
			replay.dispose();
		},
	};
}
