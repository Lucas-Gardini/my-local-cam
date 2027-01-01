import { expect, it } from "vitest";
import { arrowStep, draw, fit, focusOf, follow, pan, periodsOf, percent, place, summary, ticks, timeAt, WHOLE_DAY, zoom } from "../src/renderer/src/lib/timeline.js";

const time = (hour: number, minute = 0, second = 0) => hour * 3600 + minute * 60 + second;
const short = { from: time(10, 27), to: time(10, 32) };
const pixels = (view: { from: number; to: number }, width: number, segments: { from: number; to: number }[]) =>
	draw(segments, view, width).map(({ left, width: size }) => [left, left + size].map((value) => (value / 100) * width));

it("opens on the part of the day that has something, and a few minutes can be seen", () => {
	const view = fit([short]);
	expect(view).toEqual({ from: time(10, 20), to: time(10, 40) });
	const [[left, right]] = pixels(view, 380, [short]);
	expect(right - left).toBeGreaterThan(90);
	const [[start, end]] = pixels(fit([{ from: time(10, 40, 41), to: time(10, 40, 57) }]), 380, [{ from: time(10, 40, 41), to: time(10, 40, 57) }]);
	expect(end - start).toBeGreaterThan(10);
	expect(fit([{ from: time(23, 59), to: time(24) }])).toEqual({ from: time(23, 50), to: time(24) });
	expect(fit([{ from: time(9, 50), to: time(10, 10) }])).toEqual({ from: time(9, 30), to: time(10, 30) });
	expect(fit([{ from: time(8, 20), to: time(11, 10) }])).toEqual({ from: time(8), to: time(12) });
});

it("shows the whole day when it is empty or spread over it", () => {
	expect(fit([])).toEqual(WHOLE_DAY);
	expect(fit([short, { from: time(23), to: time(23, 5) }])).toEqual(WHOLE_DAY);
});

it("includes the position that has just passed the last hour", () => {
	expect(fit([{ from: time(9, 50), to: time(11) }], time(11, 0, 4))).toEqual({ from: time(9), to: time(12) });
});

it("widens what is too short, without covering a failure or inventing another", () => {
	const [[left, right]] = pixels(WHOLE_DAY, 380, [{ from: time(10), to: time(10, 0, 5) }]);
	expect(right - left).toBeCloseTo(3);
	// One minute of failure is less than one pixel of the day.
	const [first, second] = pixels(WHOLE_DAY, 380, [{ from: 0, to: time(10) }, { from: time(10, 1), to: time(12) }]);
	expect(second[0] - first[1]).toBeCloseTo(1);
	const near = pixels(WHOLE_DAY, 380, [{ from: time(10), to: time(10, 0, 5) }, { from: time(10, 8), to: time(12) }]);
	expect(near[1][0] - near[0][1]).toBeGreaterThanOrEqual(0.99);
	// Two kinds of recording that touch have no failure between them.
	const kinds = pixels(WHOLE_DAY, 380, [{ from: 0, to: time(10) }, { from: time(10), to: time(12) }]);
	expect(kinds[1][0]).toBeCloseTo(kinds[0][1]);
});

it("leaves out what is out of sight", () => {
	const view = { from: time(10), to: time(11) };
	expect(draw([{ from: time(9), to: time(9, 59, 59) }, { from: time(12), to: time(13) }], view, 900)).toEqual([]);
	expect(place(view, { from: time(8), to: time(9) })).toBeNull();
});

it("a click falls on the time drawn there, at any zoom", () => {
	for (const view of [WHOLE_DAY, fit([short]), zoom(fit([short]), 0.3, time(10, 30))])
		expect(timeAt(view, percent(view, time(10, 30)) / 100)).toBeCloseTo(time(10, 30));
});

it("approaches the time under the pointer and never leaves the day", () => {
	const view = zoom(WHOLE_DAY, 0.5, time(6));
	expect(view).toEqual({ from: time(3), to: time(15) });
	expect(zoom(view, 100, time(6))).toEqual(WHOLE_DAY);
	const closest = zoom(view, 0.0001, time(6));
	expect(closest.to - closest.from).toBe(600);
	expect(pan(view, -DAY_AND_MORE)).toEqual({ from: 0, to: time(12) });
	expect(pan(view, DAY_AND_MORE)).toEqual({ from: time(12), to: time(24) });
});
const DAY_AND_MORE = 100_000;

it("the buttons approach the position, or what was recorded", () => {
	expect(focusOf(WHOLE_DAY, [short], time(9))).toBe(time(9));
	expect(focusOf(WHOLE_DAY, [short], null)).toBe(time(10, 29, 30));
	expect(focusOf(WHOLE_DAY, [], null)).toBe(time(12));
});

it("goes along with the video, but not when the person is looking at another time", () => {
	const view = { from: time(10), to: time(11) };
	expect(follow(view, time(10, 59, 59), time(11, 0, 1)).from).toBeCloseTo(time(11, 0, 1) - 360);
	expect(follow(view, time(12), time(12, 0, 1))).toBe(view);
	expect(follow(view, time(10, 5), time(15))).toEqual({ from: time(14, 30), to: time(15, 30) });
	expect(follow(view, null, null)).toBe(view);
});

it("writes hours that fit", () => {
	expect(ticks(WHOLE_DAY, 936).map(({ label }) => label)).toEqual(["00h", "02h", "04h", "06h", "08h", "10h", "12h", "14h", "16h", "18h", "20h", "22h", "24h"]);
	expect(ticks(WHOLE_DAY, 380).map(({ label }) => label)).toEqual(["00h", "06h", "12h", "18h", "24h"]);
	expect(ticks({ from: time(10), to: time(11) }, 380).map(({ label }) => label)).toEqual(["10:00", "10:15", "10:30", "10:45", "11:00"]);
});

it("says from when to when, and in how many pieces", () => {
	expect(summary(periodsOf([short]))).toEqual({ from: "10:27", to: "10:32", pieces: 1 });
	expect(summary(periodsOf([{ from: time(10), to: time(10, 0, 9) }]))).toEqual({ from: "10:00:00", to: "10:00:09", pieces: 1 });
	expect(summary(periodsOf([{ from: time(20), to: time(24) }, short]))).toEqual({ from: "10:27", to: "24:00", pieces: 2 });
	expect(summary([])).toBeNull();
});

it("an arrow moves less when it is closer", () => {
	expect([WHOLE_DAY, { from: 0, to: 3600 }, { from: 0, to: 600 }].map(arrowStep)).toEqual([600, 30, 10]);
});
