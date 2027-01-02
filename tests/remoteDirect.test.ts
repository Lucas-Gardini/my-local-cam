import { beforeEach, expect, it } from "vitest";
// @ts-expect-error plain script of the remote page
import { carriesPicture, createPath, createWatch, reasonOf } from "../src/main/remote/page/direct.js";

let at: number;
let path: { shouldTry(): boolean; sure(): boolean; worked(): void; failed(): void; cancel(): void; again(): void; networkChanged(): void };
beforeEach(() => {
	at = 1000;
	path = createPath({ now: () => at });
});

it("one camera looks for the way, and the others follow it", () => {
	expect(path.sure()).toBe(false);
	expect(path.shouldTry()).toBe(true);
	expect(path.shouldTry()).toBe(false);
	path.worked();
	expect(path.sure()).toBe(true);
	expect([path.shouldTry(), path.shouldTry()]).toEqual([true, true]);
});
it("away from home, looks again only after a minute", () => {
	path.shouldTry();
	path.failed();
	expect(path.sure()).toBe(false);
	at += 59_999;
	expect(path.shouldTry()).toBe(false);
	at += 1;
	expect(path.shouldTry()).toBe(true);
	expect(path.shouldTry()).toBe(false);
});
it("looks at once when the app comes back or the network changes", () => {
	path.shouldTry();
	path.failed();
	path.again();
	expect(path.shouldTry()).toBe(true);
	path.worked();
	// Coming back says nothing against a way that works. Another network does.
	path.again();
	expect(path.sure()).toBe(true);
	path.networkChanged();
	expect(path.sure()).toBe(false);
	expect(path.shouldTry()).toBe(true);
});
it("a camera that leaves the screen passes its turn on", () => {
	path.shouldTry();
	path.cancel();
	expect(path.shouldTry()).toBe(true);
	path.worked();
	path.cancel();
	expect(path.sure()).toBe(true);
});
it("an answer with sound alone is not a video", () => {
	const sdp = (...video: string[]) => ["v=0", ...video, "m=audio 9 X 8", "a=sendonly", ""].join("\r\n");
	expect(carriesPicture(sdp("m=video 9 X 96", "a=sendonly"))).toBe(true);
	expect(carriesPicture(sdp("m=video 9 X 96", "a=inactive"))).toBe(false);
	expect(carriesPicture(sdp("m=video 0 X 96", "a=sendonly"))).toBe(false);
	expect(carriesPicture(sdp())).toBe(false);
});
it("only blames the network when the connection never came, or a picture stopped", () => {
	// Refused before any answer: too many videos, for example.
	expect(reasonOf({ answered: false, connected: false, shown: false })).toBe("camera");
	expect(reasonOf({ answered: true, connected: false, shown: false })).toBe("network");
	expect(reasonOf({ answered: true, connected: true, shown: false })).toBe("camera");
	expect(reasonOf({ answered: true, connected: true, shown: true })).toBe("network");
});
const limits = { asking: 5000, reaching: 2500, opening: 10_000, silence: 3000 };
it("knows when the picture stopped, but not while nobody is looking", () => {
	const watch = createWatch({ now: () => at, ...limits });
	expect(watch.seen(1, true, "connected")).toBe("playing");
	at += 2999;
	expect(watch.seen(1, true, "connected")).toBe("playing");
	// The phone in the pocket stops counting pictures.
	at += 60_000;
	expect(watch.seen(1, false, "connected")).toBe("playing");
	expect(watch.seen(1, true, "connected")).toBe("playing");
	at += 3000;
	expect(watch.seen(1, true, "connected")).toBe("lost");
});
it("a connection that closed and forgot its count is still one that had a picture", () => {
	const watch = createWatch({ now: () => at, ...limits });
	expect(watch.seen(40, true, "connected")).toBe("playing");
	expect(watch.seen(0, true, "connected")).toBe("playing");
	at += 3000;
	expect(watch.seen(0, true, "connected")).toBe("lost");
});
it("waits for the camera to send a whole picture once the house was reached", () => {
	const watch = createWatch({ now: () => at, ...limits });
	// Measured with real cameras: 1.5 s to arrange it through the VPS, and a whole picture each 4.6 s.
	at += 1500;
	expect(watch.seen(0, true, "answered")).toBe("waiting");
	at += 300;
	expect(watch.seen(0, true, "connected")).toBe("waiting");
	at += 4600;
	expect(watch.seen(0, true, "connected")).toBe("waiting");
	expect(watch.seen(1, true, "connected")).toBe("playing");
});
it("gives up soon at each step that does not come", () => {
	const unanswered = createWatch({ now: () => at, ...limits });
	at += 4999;
	expect(unanswered.seen(0, true, "asked")).toBe("waiting");
	at += 1;
	expect(unanswered.seen(0, true, "asked")).toBe("lost");
	const away = createWatch({ now: () => at, ...limits });
	at += 1500;
	expect(away.seen(0, true, "answered")).toBe("waiting");
	at += 2500;
	expect(away.seen(0, true, "answered")).toBe("lost");
	const dark = createWatch({ now: () => at, ...limits });
	expect(dark.seen(0, true, "connected")).toBe("waiting");
	at += 10_000;
	expect(dark.seen(0, true, "connected")).toBe("lost");
});
