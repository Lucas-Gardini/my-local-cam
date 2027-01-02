// Watching what the recording server kept. Plain JavaScript because the app and the page of the
// other devices use the same file.

/** The next file is opened this long before it is needed, in seconds. */
const AHEAD = 20;
/** Going on by itself closer than this to the present would cut the recording into small files. */
const CLOSE = 60_000;
/** The tag alone says too little for the browser: this is the most common profile of the cameras. */
const HEVC = 'video/mp4; codecs="hvc1.1.6.L123.B0"';

/** Null when nothing was kept after this moment. */
export function startAt(pieces, at) {
	const index = pieces.findIndex(({ to }) => to > at);
	return index < 0 ? null : { index, offset: Math.max(0, at - pieces[index].from) / 1000 };
}

/** Plays files that follow one another as a single video. */
export function createSavedPlayer({ videos: [first, second], address, onState, onEnd, ahead = true }) {
	let [front, back] = [first, second];
	let pieces = [];
	let index = 0;
	let state = null;
	let muted = true;
	/** Where the file must begin, until it is there. */
	let target = null;

	const tell = (change) => {
		if (!state) return;
		state = { ...state, ...change };
		onState(state);
	};
	const fail = (reason) => {
		front.pause();
		tell({ status: "failed", waiting: false, reason });
	};
	function load(video, piece) {
		if (video.dataset.file === piece.file) return;
		video.dataset.file = piece.file;
		video.preload = "auto";
		video.src = address(piece);
	}
	function empty(video) {
		if (!video.dataset.file) return;
		delete video.dataset.file;
		video.removeAttribute("src");
		video.load();
	}
	function begin() {
		if (target !== null && front.readyState >= 1) {
			// At the very end, the video would only say that it ended.
			front.currentTime = Math.min(target, Math.max(0, front.duration - 0.1));
			target = null;
		}
		if (state?.status === "paused") return;
		front.play()?.catch((error) => {
			// Phones only start a video with sound after a touch. Another command and errors are told elsewhere.
			if (error.name !== "NotAllowedError" || muted) return;
			muted = true;
			front.muted = true;
			tell({ muted });
			begin();
		});
	}
	function arrived({ target: video }) {
		if (video !== front || target !== null || front.paused || !state) return;
		if (state.status === "opening" || state.waiting) tell({ status: "playing", waiting: false });
	}
	function open(next, offset) {
		const piece = pieces[next];
		index = next;
		if (back.dataset.file === piece.file) [front, back] = [back, front];
		back.pause();
		back.style.visibility = "hidden";
		front.style.visibility = "visible";
		front.muted = muted;
		back.muted = true;
		target = offset;
		tell({ status: "opening", waiting: false, at: piece.from + offset * 1000, reason: undefined, audio: !!piece.audio });
		if (piece.video?.startsWith("h") && !front.canPlayType(HEVC)) return fail("format");
		if (front.error) empty(front);
		load(front, piece);
		begin();
	}

	const listeners = {
		loadedmetadata({ target: video }) {
			if (video !== front) return;
			// Only the sound was understood.
			if (!front.videoWidth) return fail("format");
			begin();
		},
		playing: arrived,
		// Inside what has already arrived, there may be no other sign.
		seeked: arrived,
		/** What had arrived is over, and the rest is on its way. */
		waiting({ target: video }) {
			if (video === front && target === null && state?.status === "playing") tell({ waiting: true });
		},
		timeupdate({ target: video }) {
			if (video !== front || target !== null || state?.status !== "playing") return;
			const piece = pieces[index];
			// HAVE_FUTURE_DATA
			tell({ at: Math.min(piece.to, piece.from + front.currentTime * 1000), waiting: state.waiting && front.readyState < 3 });
			const next = pieces[index + 1];
			if (ahead && next && front.duration - front.currentTime < AHEAD) load(back, next);
		},
		ended({ target: video }) {
			if (video !== front || !state || state.status === "paused") return;
			if (pieces[index + 1]) return open(index + 1, 0);
			const { to } = pieces[index];
			tell({ status: "ended", waiting: false, at: to });
			onEnd(to);
		},
		error({ target: video }) {
			// The other one tries again when its turn comes.
			if (video === front && front.dataset.file) fail("lost");
			else if (video === back) empty(back);
		},
	};
	for (const video of [first, second]) for (const [name, listener] of Object.entries(listeners)) video.addEventListener(name, listener);

	function stop() {
		state = null;
		for (const video of [first, second]) {
			video.pause();
			empty(video);
		}
	}
	return {
		play(list, start) {
			pieces = list;
			state = { status: "opening", waiting: false, at: 0, audio: false, muted };
			open(start.index, start.offset);
		},
		pause() {
			front.pause();
			tell({ status: "paused", waiting: false });
		},
		resume() {
			tell({ status: "opening" });
			begin();
		},
		mute(value) {
			muted = value;
			front.muted = value;
			tell({ muted });
		},
		/** The connections end too. */
		stop,
		dispose() {
			stop();
			for (const video of [first, second]) for (const [name, listener] of Object.entries(listeners)) video.removeEventListener(name, listener);
		},
	};
}

/**
 * One day of one camera: which files there are, and what plays. `read` gives the day as the server
 * keeps it, and `cut` closes the file that is still being recorded, so it can be seen.
 */
export function createReplay({ videos, address, read, cut, onChange, ahead }) {
	/** `received` is on the clock of this device, to know what time it is in the server. */
	const state = { day: null, received: 0, player: null, busy: false, problem: null, failure: null };
	/** Grows with every command: an answer asked for before it is out of date. */
	let latest = 0;
	/** Where the video did not open, to try again only once by itself. */
	let retried = false;

	const change = (next) => onChange(Object.assign(state, next));
	const now = () => (state.day ? state.day.now + performance.now() - state.received : 0);
	const ask = async (day) => ({ day: await read(day), received: performance.now() });

	const player = createSavedPlayer({
		videos,
		address,
		ahead,
		onState(next) {
			change({ player: next });
			if (next.status === "playing") retried = false;
			// The file may have been deleted to make room: the next one goes on from there.
			if (next.reason === "lost" && !retried) {
				retried = true;
				void play(next.at, { refresh: true });
			}
		},
		onEnd: (at) => void play(at, { following: true }),
	});

	/** On the clock of the server. */
	async function play(at, { following = false, refresh = false } = {}) {
		if (!state.day) return;
		const request = ++latest;
		change({ problem: null, busy: false });
		try {
			let known = state;
			let start = startAt(known.day.pieces, at);
			/** Only in the file being recorded, which can be seen after it is closed. */
			const open = () => known.day.recordingFrom !== null && (!start || at >= known.day.recordingFrom);
			const again = async () => {
				known = await ask(known.day.day);
				start = startAt(known.day.pieces, at);
			};
			if (refresh || !start || open()) {
				change({ busy: true });
				await again();
				if (open() && !(following && known.day.now - at < CLOSE)) {
					await cut();
					await again();
				}
				if (request !== latest) return;
				change({ ...known });
			}
			if (start) player.play(known.day.pieces, start);
			else if (!following) change({ problem: known.day.recordingFrom !== null ? "recording" : "nothing" });
		} catch (error) {
			if (request === latest) change({ problem: error });
		} finally {
			if (request === latest) change({ busy: false });
		}
	}
	return {
		now,
		play,
		async load(day) {
			const request = ++latest;
			player.stop();
			change({ day: null, player: null, busy: false, problem: null, failure: null });
			try {
				const next = await ask(day);
				if (request === latest) change(next);
			} catch (failure) {
				if (request === latest) change({ failure });
			}
		},
		/** The timeline goes on growing. */
		async refresh() {
			const wanted = state.day?.day;
			if (!wanted) return;
			const next = await ask(wanted).catch(() => null);
			if (next && state.day?.day === wanted) change(next);
		},
		toggle() {
			const { status, at } = state.player ?? {};
			if (status === "opening" || status === "playing") player.pause();
			else if (status === "paused") player.resume();
			else if (status) void play(at, { refresh: status === "failed" });
		},
		mute: player.mute,
		dispose() {
			latest++;
			player.dispose();
		},
	};
}
