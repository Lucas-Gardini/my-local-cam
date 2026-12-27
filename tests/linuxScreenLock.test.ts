import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLinuxScreenLock, createSignalReader } from "../src/main/linuxScreenLock";

const signal = (active: boolean, from = "org.gnome.ScreenSaver") =>
	`signal time=1.2 sender=:1.23 -> destination=(null destination) serial=9 path=/org/gnome/ScreenSaver; interface=${from}; member=ActiveChanged\n   boolean ${active}\n`;

it("reconhece a tela bloqueada em cada ambiente e ignora o desbloqueio", () => {
	const locked = vi.fn();
	const read = createSignalReader(locked);
	read(signal(false));
	expect(locked).not.toHaveBeenCalled();
	for (const from of ["org.gnome.ScreenSaver", "org.freedesktop.ScreenSaver", "org.cinnamon.ScreenSaver"])
		read(signal(true, from));
	expect(locked).toHaveBeenCalledTimes(3);
});

it("junta um aviso que chega em pedaços", () => {
	const locked = vi.fn();
	const read = createSignalReader(locked);
	for (const letter of signal(true)) read(letter);
	expect(locked).toHaveBeenCalledOnce();
});

it("ignora outros sinais que carregam um valor verdadeiro", () => {
	const locked = vi.fn();
	const read = createSignalReader(locked);
	read(signal(true).replace("member=ActiveChanged", "member=NameAcquired"));
	read(signal(true, "com.example.Player"));
	expect(locked).not.toHaveBeenCalled();
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
	const children: (EventEmitter & { stdout: PassThrough; kill: ReturnType<typeof vi.fn> })[] = [];
	const locked = vi.fn();
	const monitor = createLinuxScreenLock({
		start: () => {
			const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), kill: vi.fn() });
			children.push(child);
			return child;
		},
		locked,
	});
	return { children, locked, monitor };
}

it("só escuta enquanto a opção está ligada, com um processo só", () => {
	const { children, locked, monitor } = setup();
	monitor.set(false);
	expect(children).toHaveLength(0);
	monitor.set(true);
	monitor.set(true);
	expect(children).toHaveLength(1);
	children[0].stdout.emit("data", signal(true));
	expect(locked).toHaveBeenCalledOnce();
	monitor.set(false);
	expect(children[0].kill).toHaveBeenCalledOnce();
	children[0].emit("exit");
	vi.advanceTimersByTime(60_000);
	expect(children).toHaveLength(1);
});

it("volta a escutar se o processo cair", () => {
	const { children, monitor } = setup();
	monitor.set(true);
	children[0].emit("error", new Error("falhou"));
	children[0].emit("exit");
	expect(children).toHaveLength(1);
	vi.advanceTimersByTime(10_000);
	expect(children).toHaveLength(2);
});
