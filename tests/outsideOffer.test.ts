import { type ChildProcess, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { createRequire } from "node:module";
import { type AddressInfo, createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { RTCPeerConnection, useH264 } from "werift";
import { WebSocket } from "ws";
import { buildGo2rtcInlineConfig } from "../src/main/bridge/go2rtcConfig";
import { createDirect } from "../src/server/outside/direct";
import { createEntry } from "../src/server/outside/entry";
import { addressOf } from "../src/server/control";
import { openOutsideDevices } from "../src/server/outside/devices";
import { freePort } from "./support/ports";

const { startCamera } = createRequire(import.meta.url)("../scripts/camera.cjs") as { startCamera(): Promise<{ url: string; stop(): void }> };
const NAME = "cameras.exemplo.com";
const socket = `${process.env.RUNNER_TEMP ?? process.env.TMPDIR ?? "/tmp"}/mlc-oferta-${process.pid}.sock`;
const supported = ["win32", "linux"].includes(process.platform);
let camera: Awaited<ReturnType<typeof startCamera>>;
let bridge: ChildProcess;
let direct: ReturnType<typeof createDirect>;
let entry: ReturnType<typeof createEntry>;
let cookie: string;

beforeAll(async () => {
	if (!supported) return;
	const [api, media] = [await freePort(), await freePort()];
	camera = await startCamera();
	const config = JSON.parse(buildGo2rtcInlineConfig().replaceAll("1984", String(api)).replaceAll("8555", String(media)));
	config.streams = { sala_low: camera.url };
	const program = process.platform === "win32" ? "go2rtc.exe" : `linux-${process.arch}/go2rtc`;
	bridge = spawn(`resources/go2rtc/${program}`, ["-c", JSON.stringify(config)], { stdio: "ignore", windowsHide: true });
	await vi.waitFor(async () => expect((await fetch(`http://127.0.0.1:${api}/api`)).ok).toBe(true), 15_000);
	direct = createDirect({ webrtcPort: media, address: async () => "127.0.0.1" });
	await direct.listen(0, "127.0.0.1");
	const devices: Parameters<Parameters<typeof openOutsideDevices>[0]["write"]>[0] = [];
	const access = openOutsideDevices({ read: () => devices, write: (list) => void devices.splice(0, devices.length, ...list), now: Date.now });
	cookie = `__Host-mlc=${access.redeem(access.pair({ cameraIds: ["sala"] }).code, "x", "203.0.113.1")}`;
	entry = createEntry({
		name: NAME,
		access,
		cameras: () => [{ id: "sala", name: "Sala", orientation: { rotation: 0, mirrored: false }, lowStreamName: "sala_low", highStreamName: "sala_low" }],
		layouts: () => [],
		bridgeUrl: () => `ws://127.0.0.1:${api}`,
		local: () => null,
		direct,
		changed() {},
	});
	await entry.listenAt(socket);
}, 30_000);
afterAll(async () => {
	if (!supported) return;
	await entry?.close();
	await direct?.close();
	bridge?.kill();
	camera?.stop();
});

/** Sends the offer as the page does, and returns the answer. */
async function ask(sdp: string) {
	const { connect } = await import("node:net");
	const client = new WebSocket(`ws://${NAME}/ws?camera=sala&path=direct`, { headers: { origin: `https://${NAME}`, cookie }, createConnection: () => connect(addressOf(socket)) });
	await once(client, "open");
	client.send(JSON.stringify({ type: "webrtc/offer", value: sdp }));
	const { type, value } = JSON.parse(String((await once(client, "message"))[0]));
	expect(type).toBe("webrtc/answer");
	return { client, answer: value as string };
}

it.runIf(supported)("the real go2rtc calls nobody, and still sends the video to who calls the house", async () => {
	let called = 0;
	const udp = createSocket("udp4").on("message", () => called++);
	udp.bind(0, "127.0.0.1");
	const tcp = createServer((other) => {
		called++;
		other.on("error", () => {}).destroy();
	}).listen(0, "127.0.0.1");
	await Promise.all([once(udp, "listening"), once(tcp, "listening")]);
	const peer = new RTCPeerConnection({ iceServers: [], iceUseTcp: true, iceAdditionalHostAddresses: ["127.0.0.1"], codecs: { video: [useH264()] } });
	const transceiver = peer.addTransceiver("video", { direction: "recvonly" });
	let packets = 0;
	transceiver.onTrack.subscribe((track) => track.onReceiveRtp.subscribe(() => packets++));
	await peer.setLocalDescription(await peer.createOffer());
	const offer = `${peer.localDescription?.sdp.trimEnd()}\r\n${[
		`a=candidate:1 1 udp 2130706431 127.0.0.1 ${udp.address().port} typ host`,
		`a=candidate:2 1 tcp 1518280447 127.0.0.1 ${(tcp.address() as AddressInfo).port} typ host tcptype passive`,
	].join("\r\n")}\r\n`;
	const { client, answer } = await ask(offer);
	try {
		await peer.setRemoteDescription({ type: "answer", sdp: answer });
		await vi.waitFor(() => expect(packets).toBeGreaterThan(10), 10_000);
		await wait(2000);
		expect(called).toBe(0);
	} finally {
		client.terminate();
		await peer.close();
		udp.close();
		tcp.close();
	}
}, 30_000);
