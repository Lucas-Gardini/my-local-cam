import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { provideHost } from "../src/main/host";
import { memoryHost } from "./support/memoryHost";
import { go2rtcService as bridge } from "../src/main/bridge/go2rtcService";

provideHost(memoryHost());
vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("node:fs/promises", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:fs/promises")>()),
	unlink: async () => {},
}));
vi.mock("node:net", () => ({
	createServer: () =>
		Object.assign(new EventEmitter(), {
			listen(this: EventEmitter, _opts: unknown, callback: () => void) {
				if (busy) this.emit("error", new Error("busy"));
				else callback();
			},
			close(callback: () => void) {
				callback();
			},
		}),
}));
let busy = false;
const a = {
	id: "a",
	name: "a",
	lowStreamName: "al",
	highStreamName: "ah",
	lowSource: "rtsp://local/1",
	highSource: "rtsp://local/2",
};
const b = { ...a, id: "b", lowStreamName: "bl", highStreamName: "bh" };
class Child extends EventEmitter {
	pid = 12345;
	exitCode: number | null = null;
	kill() {
		this.exitCode = 0;
		this.emit("exit", 0);
		return true;
	}
}
let child: Child;
const writes: string[] = [];
const frames: string[] = [];
let frame: Uint8Array<ArrayBuffer> | null = null;
const streams = new Map<string, string>();
let refused = "",
	probeError = "",
	connected = false;
beforeEach(() => {
	vi.useFakeTimers();
	vi.mocked(spawn)
		.mockReset()
		.mockImplementation(() => (child = new Child()) as unknown as ReturnType<typeof spawn>);
	vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
		const { pathname, searchParams: q } = new URL(url);
		if (pathname === "/api/schemes") return Response.json(["rtsp"]);
		if (pathname === "/api") return Response.json({});
		if (pathname === "/api/frame.mp4") {
			frames.push(q.get("src")!);
			if (!frame) throw new DOMException("timeout", "TimeoutError");
			return new Response(frame);
		}
		const name = q.get("name") || q.get("src") || "";
		if (init.method && init.method !== "GET") {
			writes.push(init.method + " " + pathname + " " + name);
			if (pathname === "/api/preload") {
				if (init.method === "PUT" && probeError === "timeout")
					throw new DOMException("timeout", "TimeoutError");
				return new Response(probeError || "config file disabled", {
					status: 500,
				});
			}
			if (init.method === "DELETE") streams.delete(name);
			else if (name !== refused) streams.set(name, q.get("src")!);
			return new Response("config file disabled", { status: 400 });
		}
		return Response.json(
			Object.fromEntries(
				[...streams].map(([name, url]) => [
					name,
					{
						producers: [connected ? { id: 1, url, medias: ["audio, recvonly, PCMA/8000", "video, recvonly, H265"] } : { url }],
					},
				]),
			),
		);
	});
});
afterEach(async () => {
	await bridge.stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	streams.clear();
	writes.length = 0;
	frames.length = 0;
	frame = null;
	busy = false;
	refused = "";
	connected = false;
	probeError = "";
});
it("leaves B and unchanged quality untouched and serializes updates", async () => {
	await bridge.start([a, b]);
	writes.length = 0;
	await Promise.all([
		bridge.start([{ ...a, name: "novo" }, b]),
		bridge.start([{ ...a, highSource: "rtsp://local/3", highStreamName: "ah2" }, b]),
	]);
	expect(spawn).toHaveBeenCalledTimes(1);
	expect(writes).toEqual(["PUT /api/streams ah2", "DELETE /api/streams ah"]);
});
it("rejects a previous source under the same name, retries only pending changes", async () => {
	await bridge.start([a, b]);
	writes.length = 0;
	refused = "ah";
	const next = { ...a, highSource: "rtsp://local/3" };
	await expect(bridge.start([next, b])).rejects.toThrow();
	expect(bridge.getStatus().state).toBe("ready");
	refused = "";
	await bridge.start([next, b]);
	expect(writes).toEqual(["PUT /api/streams ah", "PUT /api/streams ah"]);
});
it("blocks occupied ports before starting or sending sources", async () => {
	busy = true;
	await expect(bridge.start([a])).rejects.toThrow(/porta/i);
	expect(spawn).not.toHaveBeenCalled();
	expect(writes).toEqual([]);
});
it("ignores stale exits after restart", async () => {
	await bridge.start([]);
	const old = child;
	await bridge.restart([]);
	old.emit("exit", 1);
	expect(bridge.getStatus().state).toBe("ready");
});
it("limits spawn retries with exponential backoff and allows manual retry", async () => {
	vi.mocked(spawn).mockImplementation(() => {
		throw new Error("spawn");
	});
	await expect(bridge.start([])).rejects.toThrow();
	let attempts = 1;
	for (const delay of [1000, 2000, 4000, 8000, 16000]) {
		await vi.advanceTimersByTimeAsync(delay - 1);
		expect(spawn).toHaveBeenCalledTimes(attempts++);
		await vi.advanceTimersByTimeAsync(1);
	}
	await vi.advanceTimersByTimeAsync(60000);
	expect(spawn).toHaveBeenCalledTimes(6);
	vi.mocked(spawn).mockImplementation(() => (child = new Child()) as unknown as ReturnType<typeof spawn>);
	await bridge.restart([]);
	expect(bridge.getStatus().state).toBe("ready");
});
it("catches child errors, restores latest sources, cancels retries on stop", async () => {
	await bridge.start([a]);
	child.emit("error", new Error("spawn"));
	streams.clear();
	await expect(bridge.sync([b])).rejects.toThrow();
	await vi.advanceTimersByTimeAsync(1000);
	expect([...streams.keys()]).toEqual(["bl", "bh"]);
	child.emit("exit", 1);
	await bridge.stop();
	await vi.advanceTimersByTimeAsync(60000);
	expect(spawn).toHaveBeenCalledTimes(2);
});
it("checks a live producer despite preload persistence error", async () => {
	await bridge.start([]);
	connected = true;
	expect((await bridge.probe(a.lowSource)).ok).toBe(true);
	expect(streams.size).toBe(0);
});
it.each([
	["timeout", "timeout"],
	["401 unauthorized", "authentication"],
	["streams: wrong user/pass", "authentication"],
	["streams: read tcp 10.0.0.2:54014->10.0.0.9:554: i/o timeout", "timeout"],
	["config file disabled", "unknown"],
])("cleans up temporary preload and stream on %s", async (err, reason) => {
	await bridge.start([]);
	probeError = err;
	expect(await bridge.probe(a.lowSource)).toMatchObject({ ok: false, reason });
	expect(writes.slice(-2)).toEqual([
		expect.stringMatching(/^DELETE \/api\/preload probe_/),
		expect.stringMatching(/^DELETE \/api\/streams probe_/),
	]);
	expect(streams.size).toBe(0);
});

it("bounds repeated crashes even when readiness briefly succeeds", async () => {
	await bridge.start([]);
	for (const delay of [1000, 2000, 4000, 8000, 16000]) {
		child.kill();
		await vi.advanceTimersByTimeAsync(delay);
	}
	child.kill();
	await vi.advanceTimersByTimeAsync(60000);
	expect(spawn).toHaveBeenCalledTimes(6);
	expect(bridge.getStatus().state).toBe("error");
});

it("keeps concurrent updates arriving during a scheduled startup", async () => {
	const start = bridge.start([a]);
	const change = bridge.sync([b]);
	await Promise.all([start, change]);
	expect([...streams.keys()]).toEqual(["bl", "bh"]);
});
it("cancels a pending launch before touching cameras when the session closes", async () => {
	const start = bridge.start([a]);
	const stop = bridge.stop();
	await expect(start).rejects.toThrow();
	await stop;
	expect(spawn).not.toHaveBeenCalled();
	expect(writes).toEqual([]);
});
it("o teste traz um quadro pela conexão já aberta, só quando pedido", async () => {
	await bridge.start([]);
	connected = true;
	frame = new Uint8Array([1, 2, 3]);
	expect(await bridge.probe(a.lowSource)).not.toHaveProperty("picture");
	expect(frames).toEqual([]);
	const { ok, picture } = await bridge.probe(a.lowSource, true);
	expect(ok).toBe(true);
	expect(picture).toEqual({ codec: "H.265", frame: new Uint8Array([1, 2, 3]) });
	// Asked by the name already registered: no other connection, no other password attempt.
	expect(frames[0]).toMatch(/^probe_/);
	expect(writes.at(-1)).toBe(`DELETE /api/streams ${frames[0]}`);
});
it("sem quadro, a câmera continua conectada", async () => {
	await bridge.start([]);
	connected = true;
	expect(await bridge.probe(a.lowSource, true)).toMatchObject({ ok: true, picture: { codec: "H.265", frame: null } });
});
it("starts and serves other cameras when usb:// has no v4l2 or ffmpeg", async () => {
	const originalPath = process.env.PATH;
	process.env.PATH = "";
	try {
		const usb = { ...a, id: "usb", lowStreamName: "ul", highStreamName: "uh", lowSource: "usb://0", highSource: "usb://0" };
		await bridge.start([a, usb]);
		expect(bridge.getStatus().state).toBe("ready");
		expect([...streams.keys()]).toEqual(["al", "ah"]);
		expect(await bridge.probe("usb://0")).toMatchObject({
			ok: false,
			message: expect.stringContaining("ffmpeg não instalado"),
		});
	} finally {
		process.env.PATH = originalPath;
	}
});
