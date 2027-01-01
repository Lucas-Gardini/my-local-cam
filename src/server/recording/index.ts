import type { RecordingWarning } from "@shared/recordingWarnings";
import { createCameraRecorder, type CameraRecorder, type RecorderState } from "./cameraRecorder";
import type { Segment } from "./catalog";
import { GB, toDelete } from "./cleanup";
import type { Disks } from "./disks";
import { createGate, gateKey } from "./gate";
import { place } from "./placement";
import type { RecordingSettingsStore } from "./settings";

export interface RecordedCamera {
	id: string;
	name: string;
	enabled: boolean;
	/** The HD stream in go2rtc. It changes when the address or the password does. */
	stream: string;
	source: string;
}
export interface CameraRecordingState extends Omit<RecorderState, "status"> {
	id: string;
	name: string;
	status: RecorderState["status"] | "paused";
	/** Where the oldest video that is still kept starts. */
	oldest: number | null;
}
interface Dependencies {
	cameras(): RecordedCamera[];
	settings: RecordingSettingsStore;
	disks: Disks;
	bridgeUrl(): string;
	log(message: string): void;
	isProtected?(segment: Segment): boolean;
	options?: { length?: number; silence?: number; delays?: number[] };
}

/** Below this, go2rtc, the system and the disk itself start to fail. */
const FULL = GB;
const WARN_AFTER = 2 * 60_000;

/** Keeps one recorder for each camera in use, and room in the disks. */
export function createRecording({ cameras, settings, disks, bridgeUrl, log, isProtected = () => false, options }: Dependencies) {
	const gate = createGate();
	const recorders = new Map<string, { recorder: CameraRecorder; url: string; key: string }>();
	const stopping = new Set<Promise<void>>();
	let places = new Map<string, string | null>();
	let stopped = false;
	let cleaning: Promise<void> | null = null;

	function urlOf(camera: RecordedCamera) {
		const query = new URLSearchParams({ src: camera.stream });
		// G.711, the sound of most cameras, only fits in MP4 as FLAC. go2rtc converts it, without FFmpeg.
		if (settings.camera(camera.id).sound) query.set("mp4", "flac");
		else query.set("video", "h264,h265");
		return `${bridgeUrl()}/api/stream.mp4?${query}`;
	}
	function release(id: string) {
		const entry = recorders.get(id);
		if (!entry) return;
		recorders.delete(id);
		const work = entry.recorder.stop().finally(() => stopping.delete(work));
		stopping.add(work);
	}
	const active = () => cameras().filter(({ enabled }) => enabled);

	/** Call it whenever something may have changed. Does nothing if nothing did. */
	function update(): void {
		if (stopped) return;
		const list = active();
		const before = places;
		places = place(
			list.map(({ id }) => ({ id, disk: settings.camera(id).disk })),
			disks.settings(),
			disks.healthy(),
		);
		const wanted = new Set(list.map(({ id }) => id));
		for (const id of [...recorders.keys()]) if (!wanted.has(id)) release(id);
		for (const camera of list) {
			const { id } = camera;
			const url = urlOf(camera);
			const key = gateKey(camera.source);
			const known = recorders.get(id);
			if (known?.url === url) {
				if (before.get(id) !== places.get(id) && known.recorder.state().status === "no-disk") known.recorder.wake();
				continue;
			}
			// Another name for the stream: the camera was edited, or the user asked to connect again.
			if (known && new URL(known.url).searchParams.get("src") !== camera.stream) gate.forget(key);
			release(id);
			recorders.set(id, {
				url,
				key,
				recorder: createCameraRecorder({
					camera: id,
					url,
					key,
					gate,
					target() {
						const name = places.get(id);
						const catalog = name ? disks.catalog(name) : null;
						return name && catalog ? { disk: name, catalog } : null;
					},
					diskFailed(name, error) {
						if ((error as NodeJS.ErrnoException).code === "ENOSPC") disks.setRoom(name, true, true);
						else disks.failed(name, error);
						void clean();
					},
					log,
					...options,
				}),
			});
		}
	}

	async function cleanDisk(disk: ReturnType<Disks["settings"]>[number]) {
		const catalog = disks.catalog(disk.name);
		if (!catalog) return;
		const open = [...recorders.values()].reduce((total, { recorder }) => {
			const file = recorder.open();
			return total + (file?.disk === disk.name ? file.size : 0);
		}, 0);
		const { free, total } = await disks.space(disk);
		const { remove, stuck } = toDelete({ free, total, limit: disk.limit, used: catalog.used() + open, segments: catalog.all(), isProtected });
		let freed = 0;
		for (const segment of remove) {
			await catalog.remove(segment);
			freed += segment.size;
		}
		const full = free + freed < FULL || (disk.limit !== null && stuck && catalog.used() + open > disk.limit * 1.1);
		disks.setRoom(disk.name, stuck, full);
	}
	function clean(): Promise<void> {
		cleaning ??= Promise.all(disks.settings().map((disk) => cleanDisk(disk).catch((error) => disks.failed(disk.name, error as Error))))
			.then(() => {})
			.finally(() => {
				cleaning = null;
			});
		return cleaning;
	}
	const segments = (camera: string, from?: number, to?: number) =>
		disks
			.catalogs()
			.flatMap((catalog) => catalog.list(camera, from, to))
			.sort((a, b) => a.from - b.from);

	function describe(): CameraRecordingState[] {
		return cameras().map(({ id, name, enabled }) => {
			const oldest = Math.min(...disks.catalogs().map((catalog) => catalog.list(id)[0]?.from ?? Number.POSITIVE_INFINITY));
			const state = recorders.get(id)?.recorder.state();
			const known = { id, name, oldest: Number.isFinite(oldest) ? oldest : null };
			if (enabled && state) return { ...state, ...known };
			return { ...known, status: enabled ? "opening" : "paused", since: 0, reason: null, until: null, disk: null, video: null, audio: null, lastFailure: null };
		});
	}

	return {
		update,
		clean,
		segments,
		describe,
		gate,
		/** The file still being recorded, which is not in the catalog yet. */
		current: (camera: string) => recorders.get(camera)?.recorder.open() ?? null,
		warnings(now = Date.now()): RecordingWarning[] {
			const troubled = disks.describe().flatMap(({ name, problem, full, stuck }): RecordingWarning[] => {
				if (problem) return [{ kind: "disk", name }];
				return full || stuck ? [{ kind: "disk-full", name, stopped: full }] : [];
			});
			const silent = describe().flatMap(({ name, status, since, reason }): RecordingWarning[] => {
				if (status === "recording" || status === "paused" || now - since < WARN_AFTER) return [];
				return [{ kind: "camera", name, reason: status === "no-disk" ? "no-disk" : reason }];
			});
			return [...troubled, ...silent];
		},
		/** Ends the current file of the camera, to show what has just happened. */
		cut: async (camera: string) => recorders.get(camera)?.recorder.cut(),
		async leaveDisk(name: string) {
			await Promise.all([...recorders.values()].map(({ recorder }) => recorder.leave(name)));
		},
		async stop() {
			stopped = true;
			for (const id of [...recorders.keys()]) release(id);
			await Promise.all(stopping);
			await cleaning;
		},
	};
}
export type Recording = ReturnType<typeof createRecording>;
