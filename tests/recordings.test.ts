import { createRequire } from "node:module";
import net from "node:net";
import { afterEach, expect, it } from "vitest";
import { connectDvr, FrameReader, listFiles, PacketReader, packet, sofiaHash } from "../src/main/recordings/dvr";
import { Playback } from "../src/main/recordings/playback";
import { startRelay } from "../src/main/recordings/relay";
import { parseTime, writeTime } from "../src/main/recordings/time";

const { startDvr } = createRequire(import.meta.url)("../scripts/dvr.cjs");
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
	for (const run of cleanup.splice(0).reverse()) await run();
});
const file = (from: string, to: string, kind = "R", Channel = 0) => ({
	FileName: `/idea0/2026-12-27/001/${from}-${to}[${kind}][@1][0].h264`,
	BeginTime: `2026-12-27 ${from}`,
	EndTime: `2026-12-27 ${to}`,
	Channel,
});
const files = [file("10:00:00", "10:30:00"), file("10:30:00", "10:30:04", "M"), file("12:00:00", "12:10:00")];
async function dvr(options = {}) {
	const device = await startDvr({ files, pace: 20, ...options });
	cleanup.push(() => device.stop());
	return { device, target: { host: "127.0.0.1", port: device.port, username: "admin", password: "segredo" } };
}
const day = parseTime("2026-12-27 00:00:00");
const time = (text: string) => parseTime(`2026-12-27 ${text}`);

it("fala o formato do DVR-IP", () => {
	expect(sofiaHash("")).toBe("tlJwpbo6");
	expect(sofiaHash("admin")).toBe("6QNMIQGe");
	const reader = new PacketReader();
	const sent = Buffer.concat([packet(7, 0, 1441, Buffer.from("abc")), packet(7, 1, 1426, Buffer.alloc(0))]);
	expect([...sent].flatMap((byte) => reader.feed(Buffer.from([byte])))).toEqual([
		{ session: 7, id: 1441, payload: Buffer.from("abc") },
		{ session: 7, id: 1426, payload: Buffer.alloc(0) },
	]);
	expect(() => new PacketReader().feed(Buffer.from("HTTP/1.1 400 Bad Request"))).toThrow();
	const huge = packet(0, 0, 1426, Buffer.alloc(0));
	huge.writeUInt32LE(0x7fffffff, 16);
	expect(() => new PacketReader().feed(huge)).toThrow();
	expect(writeTime(parseTime("2026-02-28 23:59:59") + 1)).toBe("2026-03-01 00:00:00");
});

it("separa os quadros e lê a hora gravada neles", () => {
	const key = Buffer.from([0, 0, 1, 0xfc, 3, 25, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 9, 9, 9, 9]);
	key.writeUInt32LE(((26 << 26) | (12 << 22) | (27 << 17) | (10 << 12) | (5 << 6) | 9) >>> 0, 8);
	const audio = Buffer.from([0, 0, 1, 0xfa, 14, 2, 2, 0, 5, 5]);
	const delta = Buffer.from([0, 0, 1, 0xfd, 1, 0, 0, 0, 7]);
	const all = Buffer.concat([key, audio, delta]);
	const reader = new FrameReader();
	const frames = [...all].flatMap((byte) => reader.feed(Buffer.from([byte])));
	expect(frames).toEqual([
		{ kind: "key", data: key, fps: 25, at: time("10:05:09") },
		{ kind: "audio", data: audio },
		{ kind: "delta", data: delta },
	]);
	expect(() => new FrameReader().feed(Buffer.from("nada disso é vídeo"))).toThrow();
});

it("lista as gravações do canal e do dia, com um só login", async () => {
	const { device, target } = await dvr({ files: [...files, file("10:00:00", "11:00:00", "R", 2)] });
	const found = await listFiles(target, 0, day, day + 86_400);
	expect(found.map(({ from, to, event }) => [writeTime(from).slice(11), writeTime(to).slice(11), event])).toEqual([
		["10:00:00", "10:30:00", "continuous"],
		["10:30:00", "10:30:04", "motion"],
		["12:00:00", "12:10:00", "continuous"],
	]);
	expect(device.log).toMatchObject({ logins: 1, queries: [{ Channel: 0, BeginTime: "2026-12-27 00:00:00" }] });
	expect(await listFiles(target, 3, day, day + 86_400)).toEqual([]);
	await expect.poll(() => device.log.open).toBe(0);
});

it("busca de novo a partir do último quando o DVR corta a lista em 64", async () => {
	const many = Array.from({ length: 150 }, (_, i) => {
		const at = (minute: number) => writeTime(day + minute * 60).slice(11);
		return file(at(i * 5), at(i * 5 + 5));
	});
	const { target } = await dvr({ files: many });
	expect(await listFiles(target, 0, day, day + 86_400)).toHaveLength(150);
});

it("tenta a senha recusada uma vez só e diz a causa", async () => {
	const { device, target } = await dvr();
	await expect(listFiles({ ...target, password: "errada" }, 0, day, day + 1)).rejects.toMatchObject({ reason: "authentication" });
	expect(device.log.refused).toBe(1);
	device.stop();
	await expect(listFiles(target, 0, day, day + 1)).rejects.toMatchObject({ reason: "unavailable" });
});

it("desiste do aparelho que aceita a conexão e não responde", async () => {
	const mute = net.createServer().listen(0, "127.0.0.1");
	cleanup.push(() => mute.close());
	await new Promise((resolve) => mute.once("listening", resolve));
	const { port } = mute.address() as net.AddressInfo;
	await expect(connectDvr({ host: "127.0.0.1", port, username: "a", password: "b" }, { timeout: 100 })).rejects.toMatchObject({ reason: "timeout" });
});

async function playback(options = {}) {
	const { device, target } = await dvr(options);
	const player = new Playback(target, await listFiles(target, 0, day, day + 86_400));
	cleanup.push(() => player.close());
	const received: Buffer[] = [];
	const detach = player.attach((data) => received.push(data));
	return { device, player, received, detach };
}

it("toca a partir da hora pedida, no ritmo do vídeo", async () => {
	const { device, player, received } = await playback();
	player.play(time("10:05:00"));
	expect(player.state()).toMatchObject({ status: "opening", at: time("10:05:00") });
	const begin = Date.now();
	await expect.poll(() => received.length, { timeout: 5000 }).toBeGreaterThan(12);
	// The device sends 50 frames a second here, but the video has 10.
	expect(Date.now() - begin).toBeGreaterThan(900);
	expect(device.log.plays).toEqual([{ Action: "Start", StartTime: "2026-12-27 10:05:00", FileName: files[0].FileName }]);
	const { status, at } = player.state();
	expect(status).toBe("playing");
	expect(at).toBeGreaterThanOrEqual(time("10:05:01"));
	expect(at).toBeLessThan(time("10:05:04"));
});

it("pula até a hora pedida quando o DVR começa sempre do início do arquivo", async () => {
	const { device, player, received } = await playback({ seeks: false });
	player.play(time("10:00:40"));
	await expect.poll(() => received.length, { timeout: 5000 }).toBeGreaterThan(2);
	expect(device.log.plays.map(({ Action }: { Action: string }) => Action)).toEqual(["Start", "DownloadStart"]);
	expect(player.state().at).toBeGreaterThanOrEqual(time("10:00:40"));
	expect(player.state().at).toBeLessThan(time("10:00:43"));
});

it("segue para o próximo arquivo, salta o intervalo sem gravação e avisa o fim", async () => {
	const { device, player } = await playback({ files: [file("10:30:00", "10:30:01"), file("12:00:00", "12:00:01")] });
	player.play(time("09:00:00"));
	await expect.poll(() => player.state().status, { timeout: 8000 }).toBe("ended");
	expect(device.log.plays.map(({ StartTime }: { StartTime: string }) => StartTime.slice(11))).toEqual(["10:30:00", "12:00:00"]);
	await expect.poll(() => device.log.open).toBe(0);
}, 10_000);

it("pausa sem segurar o DVR e continua de onde parou", async () => {
	const { device, player, received } = await playback();
	player.play(time("10:05:00"));
	await expect.poll(() => received.length, { timeout: 5000 }).toBeGreaterThan(12);
	player.pause();
	const paused = player.state();
	expect(paused.status).toBe("paused");
	await expect.poll(() => device.log.open).toBe(0);
	const { length } = received;
	await new Promise((resolve) => setTimeout(resolve, 250));
	expect(received.length).toBe(length);
	player.play();
	await expect.poll(() => received.length, { timeout: 5000 }).toBeGreaterThan(length);
	expect(player.state().at).toBeGreaterThanOrEqual(paused.at as number);
	expect(device.log.plays[1].StartTime >= "2026-12-27 10:05:01").toBe(true);
});

it("conta ao usuário quando o DVR cai", async () => {
	const { device, player, received } = await playback();
	player.play(time("10:05:00"));
	await expect.poll(() => received.length, { timeout: 5000 }).toBeGreaterThan(2);
	device.stop();
	await expect.poll(() => player.state().status, { timeout: 5000 }).toBe("failed");
	expect(player.state().message).toBeTruthy();
});

it("só abre o DVR quando alguém está assistindo", async () => {
	const { device, player, detach } = await playback();
	detach();
	player.play(time("10:05:00"));
	await new Promise((resolve) => setTimeout(resolve, 150));
	expect(device.log.plays).toEqual([]);
});

it("entrega ao go2rtc como uma câmera, só com a chave dele", async () => {
	const { player } = await playback();
	const relay = await startRelay(player);
	cleanup.push(() => relay.close());
	const { hostname, port, username, password } = new URL(relay.source);
	expect(hostname).toBe("127.0.0.1");
	player.play(time("10:05:00"));

	const enter = (secret: string) => {
		const socket = net.connect(Number(port), "127.0.0.1");
		cleanup.push(() => socket.destroy());
		const reader = new PacketReader();
		const packets: { id: number; payload: Buffer }[] = [];
		socket.on("data", (data) => packets.push(...reader.feed(data)));
		socket.on("error", () => {});
		const send = (id: number, body: object) => socket.write(packet(0, 0, id, Buffer.from(`${JSON.stringify(body)}\n\0`)));
		send(1000, { UserName: username, PassWord: sofiaHash(secret) });
		send(1413, { Name: "OPMonitor" });
		send(1410, { Name: "OPMonitor" });
		return { socket, packets };
	};
	const stranger = enter("outra");
	await expect.poll(() => stranger.socket.closed).toBe(true);
	expect(stranger.packets.some(({ id }) => id === 1412)).toBe(false);

	const { packets } = enter(password);
	await expect.poll(() => packets.filter(({ id }) => id === 1412).length, { timeout: 5000 }).toBeGreaterThan(3);
	expect(packets.slice(0, 2).map(({ id }) => id)).toEqual([1001, 1414]);
	expect(new FrameReader().feed(packets.find(({ id }) => id === 1412)?.payload as Buffer)[0].kind).toBe("key");

	// Paused, it still sends something harmless, or go2rtc would give up after five seconds.
	player.pause();
	const { length } = packets;
	await expect.poll(() => packets.length, { timeout: 3000 }).toBeGreaterThan(length);
	expect(packets.at(-1)?.payload).toEqual(Buffer.from([0, 0, 1, 0xf9, 0, 0, 0, 0]));
});
