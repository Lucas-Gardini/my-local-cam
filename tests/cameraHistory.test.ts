import type { CameraReport } from "@shared/history";
import { beforeEach, expect, it } from "vitest";
import { createCameraHistory, historySchema, type StoredHistory, TICK } from "../src/main/history/cameraHistory";
import type { PlayerState } from "../src/renderer/src/lib/player";
import { summarize } from "../src/renderer/src/lib/cameraHistory";

const MINUTE = 60_000;
const START = Date.parse("2026-12-01T12:00:00Z");
let now: number;
let ready: boolean;
let history: ReturnType<typeof createCameraHistory>;
const create = (stored: StoredHistory | null = null) =>
	createCameraHistory({ stored, unreliable: () => !ready, now: () => now });
beforeEach(() => {
	now = START;
	ready = true;
	history = create();
});
/** The app stays awake, so the ticks keep coming. */
function pass(ms: number) {
	for (const end = now + ms; now < end; ) {
		now = Math.min(end, now + TICK);
		history.tick();
	}
}
const on: CameraReport = { cameraId: "a", on: true, downFor: 0, reason: null };
const off = (downFor = 15_000): CameraReport => ({ cameraId: "a", on: false, downFor, reason: "timeout" });
const read = () => history.describe([{ id: "a", name: "A", createdAt: "" }])[0];

it("tells when it fell, for how long and why", () => {
	history.report(1, [on]);
	pass(10 * MINUTE);
	history.report(1, [off()]);
	pass(5 * MINUTE);
	expect(read().falls[0].to).toBeNull();
	history.report(1, [on]);
	pass(5 * MINUTE);
	const { falls, fallCount, time } = read();
	expect(fallCount).toBe(1);
	expect(falls[0]).toEqual({
		from: START + 10 * MINUTE - 15_000,
		to: START + 15 * MINUTE,
		recovered: true,
		reason: "timeout",
	});
	expect(time).toEqual({ on: 15 * MINUTE - 15_000, off: 5 * MINUTE + 15_000, notOpen: 0, closed: 0 });
});

it("does not call a closed video a fall", () => {
	history.report(1, [on]);
	pass(MINUTE);
	history.report(1, []);
	pass(9 * MINUTE);
	expect(read()).toMatchObject({ fallCount: 0, time: { on: MINUTE, off: 0, notOpen: 9 * MINUTE } });
});

it("does not call a closed app a fall", () => {
	history.report(1, [on]);
	pass(MINUTE);
	history.closeAll();
	const stored = historySchema.parse(JSON.parse(JSON.stringify(history.toSave())));
	now += 60 * MINUTE;
	history = create(stored);
	history.report(1, [on]);
	pass(MINUTE);
	expect(read()).toMatchObject({ fallCount: 0, time: { on: 2 * MINUTE, off: 0, notOpen: 0, closed: 60 * MINUTE } });
});

it("takes the time asleep as closed, and gives the network a minute to come back", () => {
	history.report(1, [on]);
	pass(MINUTE);
	now += 120 * MINUTE;
	history.tick();
	history.report(1, [off(120 * MINUTE)]);
	pass(30_000);
	history.report(1, [on]);
	pass(MINUTE);
	expect(read()).toMatchObject({ fallCount: 0, time: { off: 0, closed: 120 * MINUTE } });
});

it("ignores hiccups and joins what a change of quality split", () => {
	history.report(1, [on]);
	pass(MINUTE);
	history.report(1, [off(2000)]);
	now += 3000;
	history.report(1, [on]);
	pass(MINUTE);
	expect(read().fallCount).toBe(0);
	history.report(1, [off()]);
	pass(MINUTE);
	history.report(1, []);
	now += 5000;
	history.report(1, [off(1000)]);
	pass(MINUTE);
	expect(read().fallCount).toBe(1);
});

it("believes the window that has an image", () => {
	history.report(1, [on]);
	history.report(2, [off()]);
	pass(MINUTE);
	expect(read().fallCount).toBe(0);
	history.forget(1);
	pass(MINUTE);
	expect(read().fallCount).toBe(1);
});

it("does not blame the camera when go2rtc is down", () => {
	history.report(1, [on]);
	pass(MINUTE);
	ready = false;
	history.report(1, [off()]);
	pass(MINUTE);
	expect(read()).toMatchObject({ fallCount: 0, time: { off: 0 } });
});

it("forgets what is older than 30 days, and everything when asked", () => {
	history.report(1, [on]);
	history.report(1, [off()]);
	pass(MINUTE);
	history.closeAll();
	now += 31 * 24 * 60 * MINUTE;
	history.tick();
	expect(history.toSave().cameras).toEqual({});
	history.report(1, [off()]);
	pass(2 * MINUTE);
	expect(read().fallCount).toBe(1);
	const before = now;
	history.clear();
	pass(MINUTE);
	expect(read()).toMatchObject({ since: before, fallCount: 1, time: { off: MINUTE } });
});

it("says nothing about a camera until the first answer", () => {
	const state = (status: PlayerState["status"], downSince: number | null = null): PlayerState => ({
		status,
		downSince,
		attempts: 0,
		resolution: null,
		lastFailure: null,
		reason: "timeout",
	});
	const view = (cameraId: string, value: PlayerState) => ({ cameraId, state: value });
	expect(
		summarize(
			[
				view("a", state("connecting", 0)),
				view("b", state("idle")),
				view("c", state("offline", 400)),
				view("c", state("reconnecting", 100)),
				view("d", state("stalled", 100)),
				view("d", state("online")),
			],
			1000,
		),
	).toEqual([
		{ cameraId: "c", on: false, downFor: 900, reason: "timeout" },
		{ cameraId: "d", on: true, downFor: 0, reason: null },
	]);
});
