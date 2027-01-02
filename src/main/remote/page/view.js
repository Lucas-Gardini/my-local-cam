// Calculations of the remote page, apart from the screen so that they can be tested.

/** What arrives before somebody can take it, in order. More than the limit, and nothing is kept. */
export function holdBack(limit) {
	let waiting = [];
	let size = 0;
	return {
		add(deliver, bytes) {
			size += bytes;
			if (size > limit) waiting = [];
			else waiting.push(deliver);
			return size <= limit;
		},
		release() {
			for (const deliver of waiting) deliver();
		},
	};
}

const inside = (value, from, size) => value >= from && value < from + size;

/** Closes the lines and columns where no camera is left, and puts the tiles in reading order. */
export function arrange(tiles) {
	const squeeze = (start, length) => {
		const end = Math.max(0, ...tiles.map((tile) => tile[start] + tile[length]));
		const used = [];
		for (let at = 0; at < end; at++) if (tiles.some((tile) => inside(at, tile[start], tile[length]))) used.push(at);
		return used;
	};
	const columns = squeeze("x", "width");
	const rows = squeeze("y", "height");
	return {
		columns: columns.length,
		rows: rows.length,
		tiles: tiles
			.map((tile) => ({ ...tile, x: columns.indexOf(tile.x), y: rows.indexOf(tile.y) }))
			.sort((a, b) => a.y - b.y || a.x - b.x),
	};
}

const two = (value) => String(Math.floor(value)).padStart(2, "0");
/** From the seconds since midnight. */
export const clock = (at) => `${two(at / 3600)}:${two((at % 3600) / 60)}:${two(at % 60)}`;
export const dayOf = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
export function shiftDay(day, move) {
	const [year, month, date] = day.split("-").map(Number);
	return dayOf(new Date(year, month - 1, date + move));
}

const MAX_ZOOM = 8;

/** The picture always covers the frame. */
export function clampZoom({ scale, x, y }, { width, height }) {
	const limit = (offset, size) => Math.min(0, Math.max(size * (1 - scale), offset)) + 0;
	return { scale, x: limit(x, width), y: limit(y, height) };
}
export function zoomPicture(view, factor, at, size) {
	const scale = Math.min(MAX_ZOOM, view.scale * factor);
	if (scale < 1.01) return { scale: 1, x: 0, y: 0 };
	const growth = scale / view.scale;
	return clampZoom({ scale, x: at.x - (at.x - view.x) * growth, y: at.y - (at.y - view.y) * growth }, size);
}
export const panZoom = (view, dx, dy, size) => clampZoom({ ...view, x: view.x + dx, y: view.y + dy }, size);

/** 1 for the next, -1 for the previous, 0 when it was not a clear slide to the side. */
export function swipe(dx, dy) {
	if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return 0;
	return dx < 0 ? 1 : -1;
}

/** Goes around. From one that is gone, starts at the first. */
export function neighbor(ids, current, step) {
	const at = ids.indexOf(current);
	return at < 0 ? ids[0] : ids[(at + step + ids.length) % ids.length];
}

/**
 * A movement held by a finger. It is renewed while it lasts, because the camera stops by itself without that, and
 * a touch lasts long enough to be seen. `send` gets null to stop.
 */
export function createHold(send, { shortest = 300, every = 500 } = {}) {
	let wanted = null;
	let since = 0;
	let renew;
	let ending;
	function stop() {
		clearInterval(renew);
		clearTimeout(ending);
		if (!wanted) return;
		wanted = null;
		send(null);
	}
	return {
		stop,
		moving: () => wanted !== null,
		start(move) {
			clearInterval(renew);
			clearTimeout(ending);
			wanted = move;
			since = Date.now();
			send(move);
			renew = setInterval(() => send(move, true), every);
		},
		release() {
			if (!wanted) return;
			clearInterval(renew);
			clearTimeout(ending);
			ending = setTimeout(stop, Math.max(0, shortest - (Date.now() - since)));
		},
	};
}

/**
 * How long somebody has been waiting for a video: 0 says nothing, 1 that it is loading and 2 that it is slow.
 * A short stop is not worth a notice, and `changed` is called at each step.
 */
export function createPatience(changed, { soon = 600, long = 5000 } = {}) {
	let stage = 0;
	let timers = [];
	const reach = (next) => () => {
		stage = next;
		changed();
	};
	return {
		stage: () => stage,
		wait(waiting) {
			if (waiting === timers.length > 0) return;
			for (const timer of timers) clearTimeout(timer);
			stage = 0;
			timers = waiting ? [setTimeout(reach(1), soon), setTimeout(reach(2), long)] : [];
		},
	};
}
