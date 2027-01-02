import { beforeEach, expect, it } from "vitest";
import { DAY, type StoredDevice } from "../src/main/remote/access";
import { openOutsideDevices } from "../src/server/outside/devices";

const MINUTE = 60_000;
let now: number;
let stored: StoredDevice[];
let writes: number;
const open = () =>
	openOutsideDevices({
		read: () => stored,
		write(list) {
			stored = list;
			writes++;
		},
		now: () => now,
	});
beforeEach(() => {
	now = 1_000_000_000_000;
	stored = [];
	writes = 0;
});

it("the code lasts 10 minutes", () => {
	const access = open();
	const first = access.pair({ cameraIds: ["a"] });
	expect(first.expiresAt).toBe(now + 10 * MINUTE);
	now += 10 * MINUTE;
	expect(access.redeem(first.code, "iPhone", "203.0.113.1")).not.toBeNull();
	const second = access.pair({ cameraIds: ["a"] });
	now += 10 * MINUTE + 1;
	expect(access.redeem(second.code, "iPhone", "203.0.113.1")).toBeNull();
});
it("strangers never cancel the code of who received it", () => {
	const access = open();
	const { code } = access.pair({ cameraIds: ["a"] });
	for (let i = 0; i < 200; i++) expect(access.redeem("AAAAAAAA", "x", `198.51.100.${i}`)).toBeNull();
	for (let i = 0; i < 5; i++) access.redeem("AAAAAAAA", "x", "203.0.113.9");
	expect(access.redeem(code, "x", "203.0.113.9")).toBeNull();
	expect(access.redeem(code, "iPhone", "203.0.113.1")).not.toBeNull();
});
it("counts an IPv6 address by its network", () => {
	const access = open();
	const { code } = access.pair({ cameraIds: ["a"] });
	for (let i = 1; i <= 5; i++) access.redeem("AAAAAAAA", "x", `2001:db8:1:2::${i}`);
	expect(access.redeem(code, "x", "2001:0DB8:1:2:ffff::1")).toBeNull();
	expect(access.redeem(code, "x", "2001:db8:1:3::1")).not.toBeNull();
});
it("ends after 14 days without use", () => {
	const access = open();
	const token = access.redeem(access.pair({ cameraIds: ["a"] }).code, "iPhone", "203.0.113.1") as string;
	now += 13 * DAY;
	expect(access.device(token)).not.toBeNull();
	now += 14 * DAY;
	expect(access.list()).toHaveLength(1);
	now += 1;
	expect(access.device(token)).toBeNull();
	expect(stored).toEqual([]);
});
it("keeps the last address, without writing at each request", () => {
	const access = open();
	const token = access.redeem(access.pair({ cameraIds: ["a"] }).code, "iPhone", "203.0.113.1") as string;
	expect(stored[0].lastAddress).toBe("203.0.113.1");
	const before = writes;
	for (let i = 0; i < 50; i++) access.device(token, `203.0.113.${i % 2}`);
	expect(writes).toBe(before);
	now += 5 * MINUTE + 1;
	access.device(token, "203.0.113.7");
	expect(stored[0].lastAddress).toBe("203.0.113.7");
	now += 5 * MINUTE + 1;
	access.device(token, "");
	expect(stored[0].lastAddress).toBe("203.0.113.7");
});
it("shows the address at once, also before it is saved", () => {
	const access = open();
	const token = access.redeem(access.pair({ cameraIds: ["a"] }).code, "iPhone", "203.0.113.1") as string;
	now += MINUTE;
	access.device(token, "203.0.113.9");
	expect(access.list()[0]).toMatchObject({ lastAddress: "203.0.113.9", lastSeen: now });
	// The video goes on, and whoever renews it does not know the address.
	now += 5 * MINUTE;
	access.touch(stored[0].id);
	expect(stored[0].lastAddress).toBe("203.0.113.9");
});
it("goes on without the disk, but does not pretend that it removed or granted", () => {
	let broken = false;
	let tries = 0;
	const access = openOutsideDevices({
		read: () => stored,
		write(list) {
			if (broken && ++tries) throw new Error("no space");
			stored = list;
		},
		now: () => now,
	});
	const token = access.redeem(access.pair({ cameraIds: ["a"] }).code, "iPhone", "203.0.113.1") as string;
	const { code } = access.pair({ cameraIds: ["a"] });
	broken = true;
	now += 6 * MINUTE;
	for (let i = 0; i < 20; i++) expect(access.device(token, "203.0.113.1")).not.toBeNull();
	expect(tries).toBe(1);
	expect(() => access.revoke(stored[0].id)).toThrow("no space");
	expect(() => access.redeem(code, "iPhone", "203.0.113.1")).toThrow("no space");
	broken = false;
	expect(access.redeem(code, "iPhone", "203.0.113.1")).not.toBeNull();
	broken = true;
	now += 15 * DAY;
	expect(access.list()).toEqual([]);
});
it("says who must wait, and the wait ends even if they insist", () => {
	const access = open();
	for (let i = 0; i < 5; i++) access.redeem("AAAAAAAA", "x", "203.0.113.1");
	expect(access.mustWait("203.0.113.1")).toBe(true);
	expect(access.mustWait("203.0.113.2")).toBe(false);
	now += 9 * MINUTE;
	const { code } = access.pair({ cameraIds: ["a"] });
	expect(access.redeem(code, "x", "203.0.113.1")).toBeNull();
	now += MINUTE + 1;
	expect(access.mustWait("203.0.113.1")).toBe(false);
	expect(access.redeem(code, "x", "203.0.113.1")).not.toBeNull();
});
it("a flood of invented addresses costs little", () => {
	const access = open();
	const { code } = access.pair({ cameraIds: ["a"] });
	const start = performance.now();
	for (let i = 0; i < 30_000; i++) access.redeem("AAAAAAAA", "x", `10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`);
	expect(performance.now() - start).toBeLessThan(2000);
	expect(access.redeem(code, "iPhone", "203.0.113.1")).not.toBeNull();
});
