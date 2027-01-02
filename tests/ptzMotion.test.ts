import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMotion } from "../src/main/cameras/ptzMotion";

const left = () => ({ x: -0.5, y: 0, zoom: 0 });
let log: string[];
let release: (() => void) | null;
let slow: boolean;
const device = {
	move: async ({ x }: { x: number }) => {
		log.push(`mover ${x}`);
		if (slow) await new Promise<void>((resolve) => (release = resolve));
	},
	stop: async () => void log.push("parar"),
};
beforeEach(() => {
	vi.useFakeTimers();
	log = [];
	slow = false;
	release = null;
});
afterEach(() => vi.useRealTimers());

it("sem renovação, para sozinho em 1,5 s", async () => {
	const motion = createMotion(device);
	await motion.move(left());
	await vi.advanceTimersByTimeAsync(1499);
	expect(log).toEqual(["mover -0.5"]);
	await vi.advanceTimersByTimeAsync(1);
	expect(log).toEqual(["mover -0.5", "parar"]);
	expect(motion.moving()).toBe(false);
});
it("cada renovação adia a parada, e soltar para uma vez só", async () => {
	const motion = createMotion(device);
	for (let i = 0; i < 5; i++) {
		await motion.move(left());
		await vi.advanceTimersByTimeAsync(1000);
	}
	expect(log).not.toContain("parar");
	await motion.stop();
	await motion.stop();
	await vi.advanceTimersByTimeAsync(5000);
	expect(log.filter((entry) => entry === "parar")).toHaveLength(1);
});
it("soltar antes de a câmera aceitar o movimento para de novo depois", async () => {
	slow = true;
	const motion = createMotion(device);
	const moving = motion.move(left());
	await motion.stop();
	release?.();
	await moving;
	expect(log).toEqual(["mover -0.5", "parar", "parar"]);
});
it("com a câmera lenta, vale só o último pedido", async () => {
	slow = true;
	const motion = createMotion(device);
	const moving = motion.move(left());
	for (const x of [0.1, 0.2, 0.3]) await motion.move({ x, y: 0, zoom: 0 });
	slow = false;
	release?.();
	await moving;
	expect(log).toEqual(["mover -0.5", "mover 0.3"]);
});
it("uma falha manda parar e chega a quem pediu", async () => {
	const motion = createMotion({ ...device, move: () => Promise.reject(new Error("não")) });
	await expect(motion.move(left())).rejects.toThrow("não");
	expect(log).toEqual(["parar"]);
	expect(motion.moving()).toBe(false);
});
it("com a câmera lenta, mover e parar em repetição não acumula pedidos", async () => {
	const answers: (() => void)[] = [];
	const held = () => new Promise<void>((resolve) => answers.push(resolve));
	const sent: string[] = [];
	const motion = createMotion({
		move: () => (sent.push("mover"), held()),
		stop: () => (sent.push("parar"), held()),
	});
	const all: Promise<void>[] = [];
	for (let i = 0; i < 100; i++) all.push(motion.move(left()), motion.stop());
	expect(sent).toEqual(["mover", "parar"]);
	// The camera only accepts the movement now, after the stop: it is sent again.
	answers[1]();
	await vi.advanceTimersByTimeAsync(0);
	answers[0]();
	await vi.advanceTimersByTimeAsync(0);
	expect(sent).toEqual(["mover", "parar", "parar"]);
	answers[2]();
	await Promise.all(all);
	expect(motion.moving()).toBe(false);
});
