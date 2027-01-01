// What the timeline shows and where. Plain JavaScript, because phones and TVs receive this same file.
// Times are seconds since the midnight of the day.
const DAY = 86400;
const HOUR = 3600;
/** The closest it gets. */
const MIN_SPAN = 600;
/** More than this is the whole day already. */
const ALMOST_A_DAY = 12 * HOUR;
/** Files that touch leave less than this between them. */
const TOUCH = 2;
/** A recording never looks thinner than this, unless it would cover a failure. */
const MIN_WIDTH = 3;
const STEPS = [60, 120, 300, 600, 900, 1800, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR];
const LABEL = 64;
const DRAG = 8;

export const WHOLE_DAY = { from: 0, to: DAY };
const span = ({ from, to }) => to - from;
const within = (view, at) => at >= view.from && at <= view.to;
export const isWholeDay = (view) => span(view) >= DAY;

/** When there was any recording, whatever its kind. */
export function periodsOf(segments) {
	const result = [];
	for (const { from, to } of [...segments].sort((a, b) => a.from - b.from)) {
		const last = result[result.length - 1];
		if (last && from - last.to <= TOUCH) last.to = Math.max(last.to, to);
		else result.push({ from, to });
	}
	return result;
}

/** The part of the day with something recorded, and with the current position, between round times. */
export function fit(periods, at = null) {
	if (!periods.length) return WHOLE_DAY;
	const first = Math.min(periods[0].from, at === null ? DAY : at);
	const last = Math.max(periods[periods.length - 1].to, at === null ? 0 : at);
	const round = last - first <= 600 ? 600 : last - first <= HOUR ? HOUR / 2 : HOUR;
	const from = Math.min(DAY - round, Math.floor(first / round) * round);
	const to = Math.min(DAY, Math.max(from + round, Math.ceil(last / round) * round));
	return to - from > ALMOST_A_DAY ? WHOLE_DAY : { from, to };
}

/** A view of this length with `at` in this fraction of it, never out of the day. */
function around(at, fraction, length) {
	const size = Math.min(DAY, Math.max(MIN_SPAN, length));
	const from = Math.min(DAY - size, Math.max(0, at - fraction * size));
	return { from, to: from + size };
}
export const zoom = (view, factor, at) => around(at, (at - view.from) / span(view), span(view) * factor);
export const pan = (view, seconds) => around(view.from + seconds, 0, span(view));
/** What the zoom buttons approach: the position, or else what was recorded. */
export function focusOf(view, periods, at) {
	if (at !== null && within(view, at)) return at;
	const middle = (view.from + view.to) / 2;
	const shown = periods.filter(({ from, to }) => to > view.from && from < view.to).map(({ from, to }) => (from + to) / 2);
	const nearest = shown.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
	return nearest === undefined ? middle : Math.min(view.to, Math.max(view.from, nearest));
}
/** Goes along with the position, unless the person moved the timeline away from it. */
export function follow(view, before, at) {
	if (at === null || within(view, at)) return view;
	const jumped = before === null || Math.abs(at - before) > 5;
	if (!jumped && !within(view, before)) return view;
	return around(at, jumped ? 0.5 : 0.1, span(view));
}

export const timeAt = (view, fraction) => view.from + Math.min(1, Math.max(0, fraction)) * span(view);
export const percent = (view, at) => ((at - view.from) / span(view)) * 100;
/** Left and width in percent, or null when it is out of sight. */
export function place(view, { from, to }) {
	if (to < view.from || from > view.to) return null;
	return { left: percent(view, from), width: ((to - from) / span(view)) * 100 };
}
/** The recordings in sight. Short ones are widened, and a failure always keeps a pixel. */
export function draw(segments, view, width) {
	const periods = periodsOf(segments);
	const pixel = span(view) / Math.max(1, width);
	return segments.flatMap((segment) => {
		const next = periods.find(({ from }) => from > segment.to + TOUCH);
		const limit = next ? next.from - pixel : DAY;
		const inside = periods.some(({ from, to }) => from <= segment.from && to > segment.to + TOUCH);
		const wide = Math.max(segment.to, segment.from + MIN_WIDTH * pixel);
		const to = inside ? wide : Math.max(segment.from + pixel, Math.min(wide, limit));
		const where = segment.to < view.from ? null : place(view, { from: segment.from, to });
		return where ? [{ ...where, segment }] : [];
	});
}

const two = (value) => String(Math.floor(value)).padStart(2, "0");
const minutes = (at) => `${two(at / HOUR)}:${two((at % HOUR) / 60)}`;
/** The hours under the timeline, as close as the letters allow. */
export function ticks(view, width) {
	const pixels = Math.max(1, width);
	const step = STEPS.find((size) => (size / span(view)) * pixels >= LABEL) || STEPS[STEPS.length - 1];
	const edge = (20 / pixels) * 100;
	const result = [];
	for (let at = Math.ceil(view.from / step) * step; at <= view.to; at += step)
		result.push({ at, left: Math.min(100 - edge, Math.max(edge, percent(view, at))), label: step < HOUR ? minutes(at) : `${two(at / HOUR)}h` });
	return result;
}
/** From when to when, in how many pieces. Null when nothing was recorded. */
export function summary(periods) {
	if (!periods.length) return null;
	const from = periods[0].from;
	const to = periods[periods.length - 1].to;
	const time = (at) => (to - from < 120 ? `${minutes(at)}:${two(at % 60)}` : minutes(at));
	return { from: time(from), to: time(to), pieces: periods.length };
}
/** How much an arrow of the remote control moves: less when closer. */
export const arrowStep = (view) => Math.min(600, Math.max(10, Math.round(span(view) / 1440) * 10));

/** The wheel and two fingers approach, and dragging moves to the sides. Returns how to stop. */
export function bindGestures(node, { view, change }) {
	const fingers = new Map();
	let start = null;
	let moved = false;
	const box = () => node.getBoundingClientRect();
	const begin = () => {
		start = { view: view(), at: [...fingers.values()] };
	};
	const middle = ([a, b]) => (a + b) / 2;
	const apart = ([a, b]) => Math.max(20, Math.abs(a - b));
	const listeners = {
		wheel(event) {
			event.preventDefault();
			event.stopPropagation();
			const { left, width } = box();
			const current = view();
			const sideways = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
			const delta = (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 33 : 1);
			if (sideways) change(pan(current, ((event.deltaX || event.deltaY) / width) * span(current)));
			else change(zoom(current, Math.exp(Math.max(-300, Math.min(300, delta)) * 0.003), timeAt(current, (event.clientX - left) / width)));
		},
		pointerdown(event) {
			if (event.button > 0 || fingers.size === 2) return;
			if (!fingers.size) moved = false;
			fingers.set(event.pointerId, event.clientX);
			node.setPointerCapture(event.pointerId);
			begin();
		},
		pointermove(event) {
			if (!fingers.has(event.pointerId)) return;
			fingers.set(event.pointerId, event.clientX);
			const { left, width } = box();
			const at = [...fingers.values()];
			if (at.length === 2) {
				moved = true;
				const held = timeAt(start.view, (middle(start.at) - left) / width);
				change(around(held, (middle(at) - left) / width, (span(start.view) * apart(start.at)) / apart(at)));
				return;
			}
			const distance = at[0] - start.at[0];
			if (isWholeDay(start.view) || (!moved && Math.abs(distance) < DRAG)) return;
			moved = true;
			change(pan(start.view, (-distance / width) * span(start.view)));
		},
		pointerup: release,
		pointercancel: release,
		// Letting go after a movement is not choosing a time.
		click(event) {
			if (!moved) return;
			moved = false;
			event.stopPropagation();
			event.stopImmediatePropagation();
		},
	};
	function release(event) {
		if (fingers.delete(event.pointerId)) begin();
	}
	const options = (name) => (name === "wheel" ? { passive: false } : name === "click");
	for (const name of Object.keys(listeners)) node.addEventListener(name, listeners[name], options(name));
	return () => {
		for (const name of Object.keys(listeners)) node.removeEventListener(name, listeners[name], options(name));
	};
}
