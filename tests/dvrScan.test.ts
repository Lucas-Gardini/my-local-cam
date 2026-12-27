import { describe, expect, it, vi } from "vitest";
import type { CameraTestResult } from "../src/shared/camera.types";
import { scanChannels } from "../src/renderer/src/lib/dvrScan";

const online: CameraTestResult = { ok: true, status: "online", message: "conectada" };
const offline: CameraTestResult = { ok: false, status: "offline", message: "sem resposta" };
const refused: CameraTestResult = { ok: false, status: "authentication-error", message: "senha recusada" };

describe("scanChannels", () => {
	it("testa um canal por vez e avisa cada resultado", async () => {
		let open = 0;
		const seen: [number, boolean][] = [];
		const end = await scanChannels(
			[1, 2, 3],
			async (channel) => {
				expect(++open).toBe(1);
				await Promise.resolve();
				open--;
				return channel === 2 ? offline : online;
			},
			{ onStart: () => {}, onResult: (channel, result) => seen.push([channel, result.ok]), stopped: () => false },
		);
		expect(end).toBe("done");
		expect(seen).toEqual([[1, true], [2, false], [3, true]]);
	});

	it("para na primeira senha recusada, para o DVR não bloquear o usuário", async () => {
		const test = vi.fn(async () => refused);
		const end = await scanChannels([1, 2, 3], test, { onStart: () => {}, onResult: () => {}, stopped: () => false });
		expect(end).toBe("refused");
		expect(test).toHaveBeenCalledTimes(1);
	});

	it("para quando a pessoa pede e ignora o resultado que chega depois", async () => {
		let stop = false;
		const onResult = vi.fn();
		const test = vi.fn(async () => {
			stop = true;
			return online;
		});
		expect(await scanChannels([1, 2], test, { onStart: () => {}, onResult, stopped: () => stop })).toBe("stopped");
		expect(test).toHaveBeenCalledTimes(1);
		expect(onResult).not.toHaveBeenCalled();
	});
});
