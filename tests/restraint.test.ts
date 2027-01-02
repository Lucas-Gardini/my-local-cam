import { expect, it } from "vitest";
import { createBudget, createShared } from "../src/main/remote/restraint";

it("the normal use never reaches the limit", () => {
	let now = 0;
	const orders = createBudget(20, 60, () => now);
	const sounds = createBudget(50, 1500, () => now);
	// Two minutes speaking and moving at the same time.
	for (; now < 120_000; now += 40) {
		expect(sounds.spend()).toBe(true);
		if (now % 500 < 40) expect(orders.spend()).toBe(true);
	}
	expect(orders.full()).toBe(true);
	// Somebody in a hurry: eight touches a second, for a minute.
	for (const end = now + 60_000; now < end; now += 125) expect(orders.spend() && orders.spend()).toBe(true);
	// The network stopped for 20 s, and delivers everything at once.
	now += 20_000;
	for (let i = 0; i < 500; i++) expect(sounds.spend()).toBe(true);
});
it("ends, and comes back with time", () => {
	let now = 0;
	const budget = createBudget(10, 5, () => now);
	for (let i = 0; i < 5; i++) expect(budget.spend()).toBe(true);
	expect(budget.spend()).toBe(false);
	now = 100;
	expect([budget.spend(), budget.spend(), budget.full()]).toEqual([true, false, false]);
	now = 60_000;
	expect(budget.full()).toBe(true);
});
it("an answer is good for some time, and only for that version", async () => {
	let now = 0;
	let asked = 0;
	const share = createShared<number>(() => 1000, () => now);
	const ask = (version = "1") => share("a", version, { ended: false }, async () => ++asked);
	expect(await Promise.all([ask(), ask(), ask()])).toEqual([1, 1, 1]);
	now = 999;
	expect(await ask()).toBe(1);
	expect(await ask("2")).toBe(2);
	now = 2000;
	expect(await ask("2")).toBe(3);
	// What was given up or failed is not an answer.
	now = 4000;
	expect(await share("a", "2", { ended: true }, async (wanted) => (wanted() ? 9 : undefined))).toBeNull();
	await expect(share("a", "2", { ended: false }, () => Promise.reject(new Error("x")))).rejects.toThrow("x");
	expect(await ask("2")).toBe(4);
});
