import { beforeEach, expect, it, vi } from "vitest";
import { createAdvertisement } from "../src/main/remote/advertisement";
import { newRemoteName } from "../src/main/remote/mdns";
import { cleanRemoteName, REMOTE_NAME, remoteHost } from "../src/shared/remoteName";

const old = "mylocalcam-aabbcc112233.local";
const chosen = "mylocalcam-casa.local";
let address: string | undefined;
let stored: string | undefined;
let taken: string[];
let live: { name: string; address: string; lost: () => void }[];
const changed = vi.fn();
let wait: Promise<void> | null;

const create = () =>
	createAdvertisement({
		address: async () => address,
		read: () => stored,
		save: (hostname) => void (stored = hostname),
		changed,
		announce: async (name, ip, lost) => {
			await wait;
			if (taken.includes(name)) {
				lost();
				return null;
			}
			const entry = { name, address: ip, lost };
			live.push(entry);
			return () => void (live = live.filter((other) => other !== entry));
		},
	});
const announced = () => live.map(({ name, address: ip }) => `${name} ${ip}`);

beforeEach(() => {
	address = "192.168.0.2";
	stored = old;
	taken = [];
	live = [];
	wait = null;
	changed.mockClear();
});

it("converte o que foi digitado em um nome válido", () => {
	expect(cleanRemoteName("Casa do João")).toBe("casa-do-joao");
	expect(cleanRemoteName("  --PC_2.sala-- ")).toBe("pc-2-sala");
	expect(cleanRemoteName("!!!")).toBe("");
	expect(cleanRemoteName(`${"a".repeat(39)} b`)).toBe("a".repeat(39));
	for (const name of ["a", "casa-do-joao", "x".repeat(40)]) expect(remoteHost(name)).toMatch(REMOTE_NAME);
	for (const name of ["", "-a", "a-", "a.b", "A", "x".repeat(41)]) expect(remoteHost(name)).not.toMatch(REMOTE_NAME);
	expect(newRemoteName()).toMatch(REMOTE_NAME);
});

it("sorteia o primeiro nome e mantém o escolhido quando o IP muda", async () => {
	stored = undefined;
	const advertisement = create();
	advertisement.start();
	await advertisement.refresh();
	expect(stored).toMatch(REMOTE_NAME);
	expect(await advertisement.rename(chosen)).toBe(true);
	address = "192.168.0.9";
	await advertisement.refresh();
	expect(announced()).toEqual([`${chosen} 192.168.0.9`]);
	expect(stored).toBe(chosen);
});

it("troca o nome e deixa de anunciar o antigo", async () => {
	const advertisement = create();
	advertisement.start();
	await advertisement.refresh();
	expect(await advertisement.rename(chosen)).toBe(true);
	expect(announced()).toEqual([`${chosen} 192.168.0.2`]);
	expect(advertisement.hostname()).toBe(chosen);
	expect(stored).toBe(chosen);
});

it("mantém o nome anterior quando o novo já está em uso", async () => {
	taken = [chosen];
	const advertisement = create();
	advertisement.start();
	await advertisement.refresh();
	expect(await advertisement.rename(chosen)).toBe(false);
	expect(announced()).toEqual([`${old} 192.168.0.2`]);
	expect(advertisement.hostname()).toBe(old);
	expect(stored).toBe(old);
});

it("não deixa nada anunciado se o acesso for desligado durante a troca", async () => {
	const advertisement = create();
	advertisement.start();
	await advertisement.refresh();
	let release = () => {};
	wait = new Promise((resolve) => (release = resolve));
	const renaming = advertisement.rename(chosen);
	await new Promise((resolve) => setTimeout(resolve));
	advertisement.stop();
	release();
	expect(await renaming).toBe(false);
	expect(live).toEqual([]);
	expect(stored).toBe(old);
	expect(advertisement.hostname()).toBeNull();
});

it("aceita outro nome depois de perder o atual para outro computador", async () => {
	const advertisement = create();
	advertisement.start();
	await advertisement.refresh();
	live[0].lost();
	expect(advertisement.hostname()).toBeNull();
	expect(changed).toHaveBeenCalled();
	expect(await advertisement.rename(chosen)).toBe(true);
	expect(advertisement.hostname()).toBe(chosen);
});

it("não anuncia sem rede", async () => {
	address = undefined;
	const advertisement = create();
	advertisement.start();
	await advertisement.refresh();
	expect(await advertisement.rename(chosen)).toBe(false);
	expect(live).toEqual([]);
});
