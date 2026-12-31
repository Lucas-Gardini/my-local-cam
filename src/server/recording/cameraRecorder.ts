import { classifyFailure, type FailureReason } from "@shared/streamFailure";
import type { Catalog, OpenSegment } from "./catalog";
import { within } from "./disks";
import { type Fragment, FragmentReader } from "./fragments";
import type { Gate } from "./gate";

export interface RecorderState {
	status: "opening" | "recording" | "failed" | "refused" | "no-disk";
	/** When this status began. */
	since: number;
	reason: FailureReason | null;
	/** While refused, when it tries again. */
	until: number | null;
	disk: string | null;
	video: string | null;
	/** Null when the camera sent no sound, or it is off. */
	audio: string | null;
	/** The last interruption, also after it is over. */
	lastFailure: { at: number; reason: FailureReason } | null;
}
export interface Target {
	disk: string;
	catalog: Catalog;
}
interface Options {
	camera: string;
	/** `stream.mp4` of the local go2rtc: whoever watches in HD shares the same connection to the camera. */
	url: string;
	key: string;
	gate: Gate;
	/** Where to record now. Asked at each new file. */
	target(): Target | null;
	diskFailed(disk: string, error: Error): void;
	log(message: string): void;
	length?: number;
	silence?: number;
	delays?: number[];
	/** Recording for this long means that the problem is over. */
	steady?: number;
	syncEvery?: number;
	patience?: number;
	now?(): number;
}

/** The index of an ordinary MP4 has 32-bit places. */
const MAX_BYTES = 2 * 1024 ** 3;
const NO_DISK_WAIT = 5000;

class StreamError extends Error {
	constructor(readonly reason: FailureReason) {
		super(reason);
	}
}

export function createCameraRecorder({
	camera,
	url,
	key,
	gate,
	target,
	diskFailed,
	log,
	length = 5 * 60_000,
	silence = 12_000,
	delays = [1000, 2000, 4000, 8000, 16_000, 30_000],
	steady = 60_000,
	syncEvery = 5000,
	patience = 10_000,
	now = Date.now,
}: Options) {
	let state: RecorderState = { status: "opening", since: now(), reason: null, until: null, disk: null, video: null, audio: null, lastFailure: null };
	let stopped = false;
	let connection: AbortController | null = null;
	let current: { segment: OpenSegment; disk: string; catalog: Catalog; started: number } | null = null;
	const closing = new Set<Promise<void>>();
	let cutting: (() => void)[] = [];
	let wake = () => {};

	function set(status: RecorderState["status"], change: Partial<RecorderState> = {}) {
		const same = state.status === status;
		state = { ...state, reason: null, until: null, ...change, status, since: same ? state.since : now() };
	}
	const rest = (time: number) =>
		new Promise<void>((resolve) => {
			const timer = setTimeout(done, Math.min(time, 2 ** 31 - 1));
			function done() {
				clearTimeout(timer);
				resolve();
			}
			wake = done;
			if (stopped) done();
		});

	function lose(error: unknown) {
		const lost = current;
		current = null;
		if (!lost) return;
		// The handle of a disk that is gone may never answer.
		void lost.segment.abandon().catch(() => {});
		diskFailed(lost.disk, error as Error);
	}
	/** Runs beside the recording: the next file does not wait for this one. */
	function closeCurrent(): void {
		const ended = current;
		current = null;
		const waiting = cutting;
		cutting = [];
		if (!ended) {
			for (const done of waiting) done();
			return;
		}
		const work = within(ended.catalog.close(ended.segment), patience * 3)
			.then(
				() => {},
				(error) => {
					void ended.segment.abandon().catch(() => {});
					diskFailed(ended.disk, error as Error);
				},
			)
			.finally(() => {
				closing.delete(work);
				for (const done of waiting) done();
			});
		closing.add(work);
	}

	const isTime = () => {
		if (!current) return true;
		const place = target();
		return (
			cutting.length > 0 ||
			now() - current.started >= length ||
			// The clock went back: the names must follow it.
			now() < current.segment.from - 1000 ||
			current.segment.size() > MAX_BYTES ||
			place?.catalog !== current.catalog
		);
	};

	async function store(fragments: Fragment[], reader: FragmentReader) {
		let waiting: Fragment[] = [];
		const flush = async () => {
			const parts = waiting;
			waiting = [];
			if (!parts.length || !current) return;
			try {
				await within(current.segment.write(parts), patience);
			} catch (error) {
				lose(error);
			}
		};
		for (const fragment of fragments) {
			if (fragment.video && fragment.key && isTime()) {
				await flush();
				closeCurrent();
				const place = target();
				if (!place || !reader.init) {
					set("no-disk", { disk: null });
					continue;
				}
				try {
					const segment = await within(place.catalog.open(camera, now(), reader.init), patience);
					current = { segment, disk: place.disk, catalog: place.catalog, started: now() };
					set("recording", { disk: place.disk, video: reader.init.video, audio: reader.init.audio });
				} catch (error) {
					diskFailed(place.disk, error as Error);
				}
			}
			if (current) waiting.push(fragment);
		}
		await flush();
	}

	/** Until the video ends. */
	async function record(): Promise<never> {
		const own = new AbortController();
		connection = own;
		if (stopped) own.abort();
		let quiet: NodeJS.Timeout | undefined;
		const sync = setInterval(() => {
			const syncing = current;
			if (syncing) void within(syncing.segment.sync(), patience).catch((error) => current === syncing && lose(error));
		}, syncEvery);
		let done = await gate.turn(key);
		const answered = () => {
			done();
			done = () => {};
		};
		try {
			if (gate.blocked(key)) throw new StreamError("authentication");
			quiet = setTimeout(() => own.abort(), silence);
			const response = await fetch(url, { signal: own.signal, redirect: "error" });
			if (!response.ok || !response.body) throw new StreamError(classifyFailure(await response.text()));
			const reader = new FragmentReader();
			for await (const chunk of response.body) {
				const fragments = reader.feed(Buffer.from(chunk));
				if (reader.init && !reader.init.video) throw new StreamError("unsupported-codec");
				if (fragments.some(({ video }) => video)) {
					clearTimeout(quiet);
					quiet = setTimeout(() => own.abort(), silence);
					gate.accept(key);
					answered();
				}
				await store(fragments, reader);
			}
			throw new StreamError("unavailable");
		} catch (error) {
			if (error instanceof StreamError) throw error;
			throw new StreamError(own.signal.aborted ? "timeout" : classifyFailure(String((error as Error).message)));
		} finally {
			answered();
			clearTimeout(quiet);
			clearInterval(sync);
			own.abort();
			connection = null;
			closeCurrent();
		}
	}

	async function run() {
		let tries = 0;
		while (!stopped) {
			const until = gate.blocked(key);
			if (until) {
				set("refused", { reason: "authentication", until, disk: null });
				await rest(until - Date.now());
				continue;
			}
			if (!target()) {
				set("no-disk", { disk: null });
				await rest(NO_DISK_WAIT);
				continue;
			}
			if (state.status !== "failed") set("opening");
			const began = now();
			try {
				await record();
			} catch (error) {
				if (stopped) return;
				const { reason } = error as StreamError;
				const worked = state.status === "recording";
				if (worked) gate.doubt(key);
				if (reason === "authentication" && !gate.blocked(key)) gate.refuse(key);
				if (worked && now() - began >= steady) tries = 0;
				set("failed", { reason, disk: null, lastFailure: { at: now(), reason } });
				log(`câmera ${camera}: ${worked ? "o vídeo parou" : "sem vídeo"} (${reason})`);
				if (reason !== "authentication") await rest(delays[Math.min(tries++, delays.length - 1)]);
			}
		}
	}
	const running = run();

	return {
		camera,
		state: () => state,
		/** What it holds in each disk, still outside the catalog. */
		open: () => (current ? { disk: current.disk, from: current.segment.from, size: current.segment.size() } : null),
		/** Something changed: do not wait to try again. */
		wake: () => wake(),
		/** Closes the file at the next complete frame. Gives up when the camera sends none. */
		cut: (): Promise<void> =>
			current
				? within(new Promise<void>((resolve) => cutting.push(resolve)), silence).catch(() => {})
				: Promise.all(closing).then(() => {}),
		/** The disk is being removed: does not wait for a complete frame. */
		async leave(disk: string) {
			if (current?.disk === disk) closeCurrent();
			await Promise.all(closing);
		},
		async stop() {
			stopped = true;
			connection?.abort();
			wake();
			await running;
			await Promise.all(closing);
		},
	};
}
export type CameraRecorder = ReturnType<typeof createCameraRecorder>;
