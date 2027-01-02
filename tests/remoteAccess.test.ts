import { beforeEach, expect, it } from "vitest";
import { createAccess, DAY, type StoredDevice } from "../src/main/remote/access";
import { isPrivateAddress } from "../src/main/remote/address";

let now: number;
let stored: StoredDevice[];
const create = () =>
	createAccess({
		read: () => stored,
		write: (devices) => {
			stored = devices;
		},
		now: () => now,
	});
beforeEach(() => {
	now = 1_000_000_000_000;
	stored = [];
});

it("autoriza com o código e reconhece o aparelho depois", () => {
	const access = create();
	const token = access.redeem(access.pair().code, "iPhone", "10.0.0.2");
	expect(token).toMatch(/^[\w-]{43}$/);
	expect(access.device(token as string)?.name).toBe("iPhone");
	expect(create().device(token as string)?.name).toBe("iPhone");
});

it("não guarda o acesso em texto legível", () => {
	const access = create();
	const token = access.redeem(access.pair().code, "TV", "10.0.0.2") as string;
	expect(JSON.stringify(stored)).not.toContain(token);
});

it("aceita o código uma única vez, sem diferenciar maiúsculas, espaço ou hífen", () => {
	const access = create();
	const { code } = access.pair();
	const typed = ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
	expect(access.redeem(typed, "a", "10.0.0.2")).not.toBeNull();
	expect(access.redeem(code, "b", "10.0.0.2")).toBeNull();
});

it("o código vence em 5 minutos, e um novo invalida o anterior", () => {
	const access = create();
	const first = access.pair().code;
	const second = access.pair().code;
	expect(access.redeem(first, "a", "10.0.0.2")).toBeNull();
	now += 5 * 60_000 + 1;
	expect(access.redeem(second, "a", "10.0.0.2")).toBeNull();
});

it("limita as tentativas por aparelho e cancela o código após muitas erradas", () => {
	const access = create();
	const { code } = access.pair();
	for (let i = 0; i < 5; i++) access.redeem("AAAAAAAA", "x", "10.0.0.9");
	expect(access.redeem(code, "x", "10.0.0.9")).toBeNull();
	expect(access.pairing()).not.toBeNull();
	for (let i = 0; i < 20; i++) access.redeem("AAAAAAAA", "x", `10.0.1.${i}`);
	expect(access.pairing()).toBeNull();
	expect(access.redeem(code, "y", "10.0.0.3")).toBeNull();
});

it("expira após 30 dias sem uso, e cada uso renova o prazo", () => {
	const access = create();
	const token = access.redeem(access.pair().code, "a", "10.0.0.2") as string;
	for (let i = 0; i < 4; i++) {
		now += 29 * DAY;
		expect(access.device(token)).not.toBeNull();
	}
	now += 30 * DAY + 1;
	expect(access.device(token)).toBeNull();
	expect(access.list()).toEqual([]);
});

it("remover um aparelho corta o acesso na hora", () => {
	const access = create();
	const token = access.redeem(access.pair().code, "a", "10.0.0.2") as string;
	access.revoke(access.list()[0].id);
	expect(access.device(token)).toBeNull();
});

it("só aceita endereços da rede de casa ou da VPN pessoal", () => {
	for (const ok of ["192.168.0.5", "10.1.2.3", "172.16.0.1", "172.31.9.9", "100.64.0.1", "127.0.0.1", "::ffff:192.168.0.5", "169.254.1.1"])
		expect(isPrivateAddress(ok), ok).toBe(true);
	for (const bad of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "::ffff:8.8.8.8", "2001:db8::1", "", undefined])
		expect(isPrivateAddress(bad), String(bad)).toBe(false);
});

it("renomeia e limita um aparelho sem mexer nos outros nem no acesso dele", () => {
	const access = create();
	const token = access.redeem(access.pair().code, "iPhone", "10.0.0.2") as string;
	access.redeem(access.pair().code, "iPhone", "10.0.0.3");
	// Two equal phones are born with different names.
	expect(access.list().map(({ name }) => name)).toEqual(["iPhone", "iPhone 2"]);
	const [{ id }] = access.list();
	access.change(id, { name: "TV da sala", cameraIds: ["portao"] });
	expect(access.device(token)).toMatchObject({ name: "TV da sala", cameraIds: ["portao"] });
	expect(access.list()[1]).toMatchObject({ name: "iPhone 2" });
	expect(access.list()[1].cameraIds).toBeUndefined();
	access.change(id, { cameraIds: undefined });
	expect(access.device(token)?.cameraIds).toBeUndefined();
	expect(access.device(token)?.name).toBe("TV da sala");
});

it("creates the device with what was chosen for the code, and without it as before", () => {
	const access = create();
	access.redeem(access.pair({ cameraIds: ["portao"], recordings: false }).code, "iPhone", "10.0.0.2");
	expect(access.list()[0]).toMatchObject({ cameraIds: ["portao"], recordings: false });
	access.redeem(access.pair().code, "TV", "10.0.0.2");
	expect(access.list()[1].cameraIds).toBeUndefined();
	expect(access.list()[1].recordings).toBeUndefined();
	expect(JSON.stringify(stored)).not.toContain("lastAddress");
});
