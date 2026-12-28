import type { FailureReason } from "@shared/streamFailure";
import { type CameraHistory, type CameraReport, HISTORY_DAYS } from "@shared/history";
import { z } from "zod";

const DAY = 24 * 60 * 60_000;
export const TICK = 30_000;
/** Longer than this between two ticks, the computer was asleep. */
const ASLEEP = TICK * 4;
/** Changing quality or layout closes the video for a moment. */
const SAME = 60_000;
/** Shorter than this is a hiccup, not a fall. */
const HICCUP = 10_000;
/** Back from sleep, the network takes a while. */
const WAKING = 60_000;
const MAX_SEGMENTS = 3000;
const MAX_FALLS = 50;

const time = z.number().int().nonnegative();
const segmentSchema = z.object({
	from: time,
	to: time,
	on: z.boolean(),
	recovered: z.boolean().optional(),
	reason: z.enum(["authentication", "timeout", "unavailable", "unsupported-codec", "unknown"]).nullish(),
});
export const historySchema = z.object({
	version: z.literal(1),
	since: time,
	sessions: z.array(z.object({ from: time, to: time })),
	cameras: z.record(z.string(), z.array(segmentSchema)),
});
export type StoredHistory = z.infer<typeof historySchema>;
type Segment = z.infer<typeof segmentSchema>;

interface Dependencies {
	stored: StoredHistory | null;
	/** The app itself is not ready: a video that fails says nothing about the camera. */
	unreliable(): boolean;
	now?(): number;
}

const emptyHistory = (now: number): StoredHistory => ({ version: 1, since: now, sessions: [{ from: now, to: now }], cameras: {} });

/**
 * Written from what the videos on screen already tell, so it opens no connection of its own. The time
 * without an open video stays apart, because nobody was looking at the camera.
 */
export function createCameraHistory({ stored, unreliable, now = Date.now }: Dependencies) {
	let data = stored ?? emptyHistory(now());
	if (stored) data.sessions.push({ from: now(), to: now() });
	const pages = new Map<number, Map<string, { on: boolean; since: number; reason: FailureReason | null }>>();
	const open = new Map<string, Segment>();
	let last = now();
	let quietUntil = 0;

	const session = () => data.sessions[data.sessions.length - 1];

	function end(id: string, at: number, recovered = false) {
		const segment = open.get(id);
		if (!segment) return;
		open.delete(id);
		segment.to = Math.max(segment.from, at);
		if (segment.on) return;
		if (recovered) segment.recovered = true;
		if (segment.to - segment.from < HICCUP) {
			const list = data.cameras[id];
			list.splice(list.indexOf(segment), 1);
		}
	}

	function begin(id: string, on: boolean, at: number, reason: FailureReason | null) {
		const list = (data.cameras[id] ??= []);
		const previous = list.at(-1);
		const from = Math.max(at, previous?.to ?? 0, session().from);
		if (previous?.on === on && !previous.recovered && from - previous.to < SAME && previous.to >= session().from) {
			open.set(id, previous);
			return;
		}
		const segment: Segment = { from, to: Math.max(from, now()), on, ...(reason && { reason }) };
		list.push(segment);
		if (list.length > MAX_SEGMENTS) list.shift();
		open.set(id, segment);
	}

	/** One window with an image is enough: the others may be still opening. */
	function seen(id: string) {
		const views = [...pages.values()].flatMap((page) => page.get(id) ?? []);
		const down = views.length > 0 && !views.some((view) => view.on);
		if (down && (unreliable() || now() < quietUntil)) return null;
		return down ? views.reduce((a, b) => (a.since < b.since ? a : b)) : (views.find((view) => view.on) ?? null);
	}

	function update(ids: Iterable<string>) {
		const at = now();
		for (const id of new Set(ids)) {
			const view = seen(id);
			const current = open.get(id);
			if (view && current?.on === view.on) {
				current.to = at;
				if (view.reason) current.reason = view.reason;
				continue;
			}
			if (!view && !current) continue;
			// The image stopped before the app noticed it.
			const start = view && !view.on ? Math.max(view.since, current?.from ?? 0) : at;
			end(id, start, !!view?.on);
			if (view) begin(id, view.on, start, view.reason);
		}
	}
	const everyone = () => [...open.keys(), ...[...pages.values()].flatMap((page) => [...page.keys()])];

	function prune() {
		const limit = now() - HISTORY_DAYS * DAY;
		data.sessions = data.sessions.filter(({ to }) => to >= limit);
		for (const [id, list] of Object.entries(data.cameras)) {
			const kept = list.filter((segment) => segment.to >= limit || open.get(id) === segment);
			if (kept.length || open.has(id)) data.cameras[id] = kept;
			else delete data.cameras[id];
		}
	}

	function tick() {
		const at = now();
		if (at - last > ASLEEP || at < last) {
			for (const id of [...open.keys()]) end(id, Math.min(last, at));
			session().to = Math.min(last, at);
			data.sessions.push({ from: at, to: at });
			quietUntil = at + WAKING;
		}
		last = at;
		session().to = at;
		update(everyone());
	}

	return {
		tick,
		report(page: number, reports: CameraReport[]) {
			const at = now();
			const before = pages.get(page);
			pages.set(
				page,
				new Map(reports.map(({ cameraId, on, downFor, reason }) => [cameraId, { on, since: at - downFor, reason }])),
			);
			update([...(before?.keys() ?? []), ...reports.map(({ cameraId }) => cameraId)]);
		},
		/** A window closed, or its page fell. */
		forget(page: number) {
			const before = pages.get(page);
			pages.delete(page);
			update(before?.keys() ?? []);
		},
		/** The app locked: every video closed at once, with no time for the pages to tell. */
		closeAll() {
			pages.clear();
			update(open.keys());
		},
		resumed() {
			quietUntil = now() + WAKING;
		},
		clear() {
			data = emptyHistory(now());
			open.clear();
			update(everyone());
		},
		toSave(): StoredHistory {
			tick();
			prune();
			return data;
		},
		describe(cameras: { id: string; name: string; createdAt: string }[]): CameraHistory[] {
			tick();
			const at = now();
			return cameras.map(({ id, name, createdAt }) => {
				const since = Math.min(at, Math.max(data.since, at - HISTORY_DAYS * DAY, Date.parse(createdAt) || 0));
				const inside = ({ from, to }: { from: number; to: number }) => Math.max(0, to - Math.max(from, since));
				const total = (list: { from: number; to: number }[]) => list.reduce((sum, entry) => sum + inside(entry), 0);
				const segments = (data.cameras[id] ?? []).filter(({ to }) => to >= since);
				const down = segments.filter(({ on }) => !on);
				const [on, off, running] = [total(segments.filter((entry) => entry.on)), total(down), total(data.sessions)];
				return {
					cameraId: id,
					name,
					since,
					fallCount: down.length,
					falls: down
						.slice(-MAX_FALLS)
						.reverse()
						.map((segment) => ({
							from: segment.from,
							to: open.get(id) === segment ? null : segment.to,
							recovered: !!segment.recovered,
							reason: segment.reason ?? null,
						})),
					time: { on, off, notOpen: Math.max(0, running - on - off), closed: Math.max(0, at - since - running) },
				};
			});
		},
	};
}
