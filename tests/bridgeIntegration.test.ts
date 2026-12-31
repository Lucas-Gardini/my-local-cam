import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { get, createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { provideHost } from "../src/main/host";
import { memoryHost } from "./support/memoryHost";
import { go2rtcBaseUrl, go2rtcService as bridge } from "../src/main/bridge/go2rtcService";
import { buildGo2rtcInlineConfig } from "../src/main/bridge/go2rtcConfig";

provideHost(memoryHost());
let port = 0;
vi.mock("../src/main/bridge/go2rtcConfig", async (importOriginal) => {
	const config = await importOriginal<typeof import("../src/main/bridge/go2rtcConfig")>();
	return {
		...config,
		get GO2RTC_PORT() {
			return port;
		},
		deleteLegacyGo2rtcConfig: async () => {},
		buildGo2rtcLaunchArguments: () => {
			const value = JSON.parse(config.buildGo2rtcInlineConfig());
			value.api.listen = "127.0.0.1:" + port;
			value.webrtc = { listen: "" };
			return ["-c", JSON.stringify(value)];
		},
	};
});

it.each([
	["go2rtc.exe", "f2a9ab0f10f6e2fc998e320fda15d01edf5b3c66a5f834371e683c1d9bc899ba"],
	["linux-x64/go2rtc", "1929e3f41bbb9dae76e0180a25271f019c66e291aef316e225fd044fbb51686c"],
	["linux-arm64/go2rtc", "876cb62cd9140e8bb21db02b4539d44aed5b565bc24996cb94f8b9e87ea035f0"],
])("matches the verified official release: %s", async (name, digest) => {
	const file = await readFile("resources/go2rtc/" + name);
	expect(createHash("sha256").update(file).digest("hex")).toBe(digest);
});

it("restricts media listeners to the local machine", () => {
	const config = JSON.parse(buildGo2rtcInlineConfig());
	expect(config.rtsp?.listen).toBe("");
	expect(config.webrtc?.listen).toMatch(/^127\.0\.0\.1:/);
});

function handshake(base: string, origin: string): Promise<number | undefined> {
	return new Promise((resolve, reject) => {
		const request = get(base + "ws?src=a", {
			headers: {
				Origin: origin,
				Connection: "Upgrade",
				Upgrade: "websocket",
				"Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
				"Sec-WebSocket-Version": "13",
			},
		});
		request.setTimeout(3000, () => request.destroy(new Error("No handshake response")));
		request.on("error", reject);
		request.on("upgrade", (response, socket) => {
			socket.destroy();
			resolve(response.statusCode);
		});
		request.on("response", (response) => {
			response.resume();
			resolve(response.statusCode);
		});
	});
}
it.runIf(["win32", "linux"].includes(process.platform))(
	"switches an active source without interrupting a control producer on bundled go2rtc",
	async () => {
		// Minimal multipart transport fixture. Counts packets, without testing image decoding.
		const server = createServer((req, res) => {
			res.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
			const frame = Buffer.concat([
				Buffer.from("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 6\r\n\r\n"),
				Buffer.from([255, 216, req.url?.charCodeAt(1) ?? 0, 2, 255, 217, 13, 10]),
			]);
			const timer = setInterval(() => res.write(frame), 40);
			res.on("close", () => clearInterval(timer));
		});
		const reservation = createServer().listen(0, "127.0.0.1");
		await once(reservation, "listening");
		port = (reservation.address() as AddressInfo).port;
		reservation.close();
		await once(reservation, "close");
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const source = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/";
		const camera = (id: string) => ({
			id,
			name: id,
			lowSource: source + id,
			highSource: source + id + "hd",
			lowStreamName: id,
			highStreamName: id + "hd",
		});
		const base = go2rtcBaseUrl() + "/api/";
		const preload = async (name: string) => {
			const response = await fetch(base + "preload?src=" + name, {
				method: "PUT",
				signal: AbortSignal.timeout(3000),
			});
			await response.text();
		};
		const registry = async () =>
			(await fetch(base + "streams", { signal: AbortSignal.timeout(3000) })).json();
		// go2rtc answers before the first packet arrives, so the counters may not exist yet.
		const received = async (names: string[], from: Record<string, number> = {}) => {
			for (let i = 0; i < 60; i++) {
				const now = await registry();
				if (names.every((name) => now[name]?.producers?.[0]?.bytes_recv > (from[name] ?? 0))) return now;
				await wait(50);
			}
			throw new Error("Sem dados: " + names.join());
		};
		try {
			await bridge.start([camera("a"), camera("b")]);
			expect(await handshake(base, "null")).toBe(403);
			expect(await handshake(base, "https://example.org")).toBe(403);
			expect(await handshake(base, go2rtcBaseUrl())).toBe(101);
			await preload("a");
			await preload("b");
			const before = await received(["a", "b"]);
			await bridge.sync([{ ...camera("a"), lowSource: source + "new", lowStreamName: "a2" }, camera("b")]);
			await preload("a2");
			expect(await bridge.probe(source + "probe")).toMatchObject({ ok: true });
			const after = await received(["a2", "b"], { b: before.b.producers[0].bytes_recv });
			expect(Object.keys(after).sort()).toEqual(["a2", "ahd", "b", "bhd"]);
			expect(after.a2.producers[0].url).toBe(source + "new");
			expect(after.b.producers[0].id).toBe(before.b.producers[0].id);
		} finally {
			await bridge.stop();
			server.closeAllConnections();
			server.close();
		}
	},
	25000,
);

it.runIf(["win32", "linux"].includes(process.platform))(
	"registers sources with credentials, which go2rtc hides in its answers",
	async () => {
		const reservation = createServer().listen(0, "127.0.0.1");
		await once(reservation, "listening");
		port = (reservation.address() as AddressInfo).port;
		reservation.close();
		await once(reservation, "close");
		const camera = (password: string) => ({
			id: "a",
			name: "a",
			lowSource: `rtsp://ana:${password}@127.0.0.1:9/user=1?subtype=1`,
			highSource: `dvrip://ana:${password}@127.0.0.1:9?channel=0&subtype=0`,
			lowStreamName: "a",
			highStreamName: "ahd",
		});
		try {
			await bridge.start([camera("s%40nha-1")]);
			expect(bridge.getStatus()).toMatchObject({ state: "ready", message: undefined });
			await bridge.sync([camera("s%40nha-2")]);
			const answer = await (await fetch(go2rtcBaseUrl() + "/api/streams")).text();
			expect(Object.keys(JSON.parse(answer)).sort()).toEqual(["a", "ahd"]);
			expect(answer).not.toContain("nha-");
			// go2rtc refuses this one, so it must not be taken as registered.
			await expect(bridge.sync([{ ...camera("x"), lowSource: "nada://ana:x@127.0.0.1/" }])).rejects.toThrow();
			await bridge.sync([]);
			expect(await (await fetch(go2rtcBaseUrl() + "/api/streams")).json()).toEqual({});
		} finally {
			await bridge.stop();
		}
	},
	25000,
);
