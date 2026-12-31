import { expect, it } from "vitest";
import { createHandover } from "../src/renderer/src/lib/handover";

const video = (name: string) => ({
	name,
	closed: 0,
	close() {
		this.closed++;
	},
});
const settle = () => Promise.resolve();

it("entrega o vídeo a quem abre na mesma mudança, sem fechar", async () => {
	const handover = createHandover<ReturnType<typeof video>>();
	const sd = video("sd");
	handover.leave("a", sd);
	expect(handover.take("a", "hd")).toBe(sd);
	expect(handover.take("a", "sd")).toBeUndefined();
	await settle();
	expect(sd.closed).toBe(0);
});

it("fecha uma vez o que ninguém quis e nunca o entrega depois", async () => {
	const handover = createHandover<ReturnType<typeof video>>();
	const sd = video("sd");
	handover.leave("a", sd);
	expect(handover.take("b", "sd")).toBeUndefined();
	await settle();
	expect(sd.closed).toBe(1);
	expect(handover.take("a", "sd")).toBeUndefined();
});

it("prefere a mesma transmissão e fecha a que sobrou", async () => {
	const handover = createHandover<ReturnType<typeof video>>();
	const [sd, hd] = [video("sd"), video("hd")];
	handover.leave("a", sd);
	handover.leave("a", hd);
	expect(handover.take("a", "hd")).toBe(hd);
	await settle();
	expect([sd.closed, hd.closed]).toEqual([1, 0]);
});
