import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";
import * as onvif from "../src/main/cameras/onvifResolver";
import type { Camera } from "@shared/camera.types";

const { move, stop, createSocket, options } = vi.hoisted(() => ({
	move: vi.fn(),
	stop: vi.fn(),
	createSocket: vi.fn(),
	options: vi.fn(),
}));
vi.mock("node:dgram", () => ({ createSocket }));
let stream = "rtsp://other/hd";
const ptzProfile = {
	$: { token: "p" },
	PTZConfiguration: { defaultContinuousPanTiltVelocitySpace: "speed" },
};
let profiles: unknown[] = [ptzProfile];
vi.mock("onvif", () => ({
	Cam: class {
		profiles = profiles;
		continuousMove = move;
		stop = stop;
		getStreamUri({ profileToken }: { profileToken: string }, callback: Function) {
			callback(null, { uri: stream.replace("{token}", profileToken) });
		}
		constructor(opts: unknown, callback: Function) {
			options(opts);
			callback.call(this, null);
		}
	},
}));
const camera = {
	id: "one",
	sourceType: "onvif",
	enabled: true,
	name: "A",
	username: "u",
	password: "pw",
	xaddrs: "https://cam/onvif/device_service",
	low_quality_url: "",
	high_quality_url: "",
} as Camera & { low_quality_url: string; high_quality_url: string };
beforeEach(() => {
	stream = "rtsp://other/hd";
	profiles = [ptzProfile];
	move.mockReset().mockImplementation((_, cb) => cb());
	stop.mockReset().mockImplementation((_, cb) => cb());
});
it("rejects unauthorized hosts and pins HTTPS service addresses", async () => {
	await expect(onvif.resolveOnvifCamera(camera)).rejects.toThrow(/other/);
	expect(options).toHaveBeenCalledWith(expect.objectContaining({ useSecure: true, preserveAddress: true }));
	expect((await onvif.resolveOnvifCamera({ ...camera, authorizedRtspHost: "other" })).highSource).toBe(
		"rtsp://u:pw@other/hd",
	);
});
it("accepts same-host advertised RTSP port", async () => {
	stream = "rtsp://cam:1554/hd";
	expect((await onvif.resolveOnvifCamera(camera)).lowSource).toBe("rtsp://u:pw@cam:1554/hd");
});
it("closes discovery socket and suppresses candidates after cancellation", async () => {
	const devices = await import("../src/main/cameras/devices");
	const socket = Object.assign(new EventEmitter(), {
		send: vi.fn(),
		close: vi.fn(),
		setMulticastTTL: vi.fn(),
		bind: (_: number, ready: () => void) => ready(),
	});
	createSocket.mockReturnValue(socket);
	const discovery = devices.discover();
	socket.emit("message", Buffer.from("<d:XAddrs>http://192.168.0.5/onvif/device_service</d:XAddrs>"), {
		address: "192.168.0.5",
	});
	devices.cancelDiscovery();
	expect(await discovery).toEqual([]);
	expect(socket.close).toHaveBeenCalledTimes(1);
});
it("only discovers the responding device once", async () => {
	const devices = await import("../src/main/cameras/devices");
	vi.useFakeTimers();
	try {
		const socket = Object.assign(new EventEmitter(), {
			send: vi.fn(),
			close: vi.fn(),
			setMulticastTTL: vi.fn(),
			bind: (_: number, ready: () => void) => ready(),
		});
		createSocket.mockReturnValue(socket);
		const discovery = devices.discover();
		for (let i = 0; i < 2; i++)
			socket.emit(
				"message",
				Buffer.from("<d:XAddrs>http://192.168.0.5/onvif/device_service http://other/device</d:XAddrs>"),
				{ address: "192.168.0.5" },
			);
		await vi.advanceTimersByTimeAsync(6000);
		expect(await discovery).toEqual(["http://192.168.0.5/onvif/device_service"]);
	} finally {
		vi.useRealTimers();
	}
});
it("enforces advertised axes, a device timeout and immediate stop on lock", async () => {
	const devices = await import("../src/main/cameras/devices");
	expect(await devices.ptzCapabilities(camera)).toEqual({
		panTilt: true,
		zoom: false,
	});
	await expect(devices.ptz(camera, "in")).rejects.toThrow();
	await devices.ptz(camera, "left");
	expect(move).toHaveBeenCalledWith(
		expect.objectContaining({ x: -0.5, timeout: 1500 }),
		expect.any(Function),
	);
	await devices.stopCameraOperations();
	expect(stop).toHaveBeenCalledTimes(1);
	await expect(devices.ptz(camera, "left")).rejects.toThrow();
});

function profile(token: string, width: number, sourceToken?: string | number, ptz = false) {
	return {
		$: { token },
		videoSourceConfiguration: sourceToken === undefined ? undefined : { sourceToken },
		videoEncoderConfiguration: { resolution: { width, height: width / 2 } },
		PTZConfiguration: ptz ? { defaultContinuousPanTiltVelocitySpace: "speed" } : undefined,
	};
}
async function resolvedTokens() {
	stream = "rtsp://cam/{token}";
	const { lowSource, highSource } = await onvif.resolveOnvifCamera(camera);
	return [lowSource, highSource].map((source) => new URL(source).pathname.slice(1));
}
it("escolhe SD e HD do mesmo canal quando o DVR tem vários", async () => {
	profiles = [
		profile("ch1-hd", 1280, "s1"),
		profile("ch2-sd", 320, "s2"),
		profile("ch1-sd", 640, "s1"),
		profile("ch2-hd", 3840, "s2"),
	];
	expect(await resolvedTokens()).toEqual(["ch1-sd", "ch1-hd"]);
});
it("mantém a escolha por resolução em câmeras de um canal só", async () => {
	// The ONVIF library turns numeric tokens into numbers, and 0 is a valid one.
	for (const source of ["s1", 0, undefined]) {
		profiles = [profile("mid", 1280, source), profile("sd", 640, source), profile("hd", 1920, source)];
		expect(await resolvedTokens()).toEqual(["sd", "hd"]);
	}
});
it("não separa perfis sem fonte informada quando só há um canal", async () => {
	profiles = [profile("hd", 1920, "s1"), profile("sd", 640)];
	expect(await resolvedTokens()).toEqual(["sd", "hd"]);
});
it("só move o PTZ do canal que está sendo exibido", async () => {
	const devices = await import("../src/main/cameras/devices");
	profiles = [profile("ch1", 1280, "s1"), profile("ch2", 1280, "s2", true)];
	expect(await devices.ptzCapabilities(camera)).toEqual({ panTilt: false, zoom: false });
	profiles = [
		profile("ch1", 1280, "s1"),
		profile("ch2-ptz", 1280, "s2", true),
		profile("ch1-ptz", 640, "s1", true),
	];
	expect(await devices.ptzCapabilities(camera)).toEqual({ panTilt: true, zoom: false });
	await devices.ptz(camera, "left");
	expect(move).toHaveBeenCalledWith(
		expect.objectContaining({ profileToken: "ch1-ptz" }),
		expect.any(Function),
	);
});
it("abre o canal pedido no endereço, em vídeo e em PTZ", async () => {
	profiles = [
		profile("ch1-hd", 1280, "s1", true),
		profile("ch2-sd", 320, "s2"),
		profile("ch2-hd", 3840, "s2", true),
	];
	stream = "rtsp://cam/{token}";
	const second = { ...camera, xaddrs: "https://cam/onvif/device_service#channel=2" };
	const { lowSource, highSource } = await onvif.resolveOnvifCamera(second);
	expect([lowSource, highSource].map((source) => new URL(source).pathname)).toEqual(["/ch2-sd", "/ch2-hd"]);
	expect(options).toHaveBeenLastCalledWith(expect.objectContaining({ path: "/onvif/device_service" }));
	const devices = await import("../src/main/cameras/devices");
	move.mockClear();
	await devices.ptzCapabilities({ ...second, id: "two" });
	await devices.ptz({ ...second, id: "two" }, "left");
	expect(move).toHaveBeenCalledWith(expect.objectContaining({ profileToken: "ch2-hd" }), expect.any(Function));
});
it("um canal que não existe mais falha em vez de mostrar outro", async () => {
	profiles = [profile("hd", 1920, "s1"), profile("sd", 640, "s1")];
	const third = { ...camera, xaddrs: "https://cam/onvif/device_service#channel=3" };
	await expect(onvif.resolveOnvifCamera(third)).rejects.toThrow(/canal 3/i);
});
