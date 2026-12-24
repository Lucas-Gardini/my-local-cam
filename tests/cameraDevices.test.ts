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
vi.mock("onvif", () => ({
	Cam: class {
		profiles = [
			{
				$: { token: "p" },
				PTZConfiguration: { defaultContinuousPanTiltVelocitySpace: "speed" },
			},
		];
		continuousMove = move;
		stop = stop;
		getStreamUri(_: unknown, callback: Function) {
			callback(null, { uri: stream });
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
