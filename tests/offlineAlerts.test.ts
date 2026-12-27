import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";
import { addressOf, answers } from "../src/main/alerts/reach";
import { createOfflineAlerts } from "../src/main/alerts/offlineAlerts";

const SECOND = 1000;

function setup(ids: string[], options: { minutes?: number; back?: boolean } = {}) {
	const state = {
		now: 0,
		locked: false,
		down: new Set<string>(),
		cameras: ids.map((id) => ({ id, name: `Câmera ${id}`, enabled: true, source: `rtsp://${id}/sd` })),
		settings: { cameraIds: ids, minutes: options.minutes ?? 2, back: options.back ?? false },
	};
	const show = vi.fn((_title: string, _body: string) => {});
	const reach = vi.fn(async ({ host }: { host: string }) => !state.down.has(host));
	const alerts = createOfflineAlerts({
		cameras: () => state.cameras,
		settings: () => state.settings,
		isLocked: () => state.locked,
		now: () => state.now,
		reach,
		show,
	});
	/** Checks every 30 s, like the app. */
	async function pass(seconds: number) {
		for (let left = seconds; left > 0; left -= 30) {
			state.now += 30 * SECOND;
			await alerts.tick();
		}
	}
	return { state, show, reach, alerts, pass };
}

it("avisa uma vez, só depois da tolerância", async () => {
	const { state, show, pass } = setup(["a", "b"]);
	await pass(60);
	state.down.add("a");
	await pass(120);
	expect(show).not.toHaveBeenCalled();
	await pass(30);
	expect(show.mock.calls).toEqual([["Câmera a fora do ar", "Sem resposta há 2 minutos."]]);
	await pass(600);
	expect(show).toHaveBeenCalledTimes(1);
});

it("uma queda curta não avisa", async () => {
	const { state, show, pass } = setup(["a"], { back: true });
	state.down.add("a");
	await pass(90);
	state.down.clear();
	await pass(30);
	state.down.add("a");
	await pass(90);
	expect(show).not.toHaveBeenCalled();
});

it("junta em um só aviso quando todas caem, mesmo com uma verificação de diferença", async () => {
	const { state, show, pass } = setup(["a", "b", "c"]);
	state.down.add("a");
	await pass(30);
	state.down.add("b").add("c");
	await pass(300);
	expect(show.mock.calls).toEqual([["Nenhuma câmera responde", "Verifique a rede ou o gravador."]]);
});

it("várias câmeras viram um aviso com os nomes", async () => {
	const { state, show, pass } = setup(["a", "b", "c", "d", "e", "f"]);
	for (const id of ["a", "b", "c", "d", "e"]) state.down.add(id);
	await pass(300);
	expect(show.mock.calls).toEqual([["5 câmeras fora do ar", "Câmera a, Câmera b, Câmera c e mais 2."]]);
});

it("avisa a volta só se a pessoa quiser e só depois de ter avisado a queda", async () => {
	for (const back of [true, false]) {
		const { state, show, pass } = setup(["a", "b"], { back });
		state.down.add("a");
		await pass(300);
		state.down.clear();
		await pass(60);
		expect(show.mock.calls.slice(1)).toEqual(back ? [["Câmera a voltou", "Ficou fora do ar por 5 minutos."]] : []);
	}
});

it("bloqueado, não mostra o nome", async () => {
	const { state, show, pass } = setup(["a", "b"], { back: true });
	state.locked = true;
	state.down.add("a");
	await pass(300);
	state.down.clear();
	await pass(30);
	expect(show).toHaveBeenCalledTimes(2);
	expect(JSON.stringify(show.mock.calls)).not.toContain("Câmera a");
});

it("não consulta câmera pausada nem a que não foi escolhida, e canais do mesmo DVR contam como um endereço", async () => {
	const { state, reach, pass } = setup(["a", "b", "c", "d"]);
	state.cameras[0].enabled = false;
	state.settings.cameraIds = ["a", "c", "d"];
	state.cameras[2].source = "dvrip://u:p@dvr:34567?channel=0&subtype=1";
	state.cameras[3].source = "dvrip://u:p@dvr:34567?channel=1&subtype=1";
	await pass(30);
	expect(reach.mock.calls).toEqual([[{ host: "dvr", port: 34567 }]]);
	state.settings.cameraIds = [];
	await pass(30);
	expect(reach).toHaveBeenCalledTimes(1);
});

it("o tempo com o computador suspenso não conta como queda", async () => {
	const { state, show, pass } = setup(["a", "b"]);
	state.down.add("a");
	await pass(30);
	state.now += 3600 * SECOND;
	await pass(30);
	expect(show).not.toHaveBeenCalled();
	await pass(120);
	expect(show).toHaveBeenCalledTimes(1);
});

it("lê o endereço sem usar a senha", () => {
	expect(addressOf("rtsp://u:p@192.168.0.10/sd")).toEqual({ host: "192.168.0.10", port: 554 });
	expect(addressOf("rtsp://192.168.0.10:8554/sd")).toEqual({ host: "192.168.0.10", port: 8554 });
	expect(addressOf("dvrip://u:p@dvr:34568?channel=0&subtype=1")).toEqual({ host: "dvr", port: 34568 });
	expect(addressOf("rtsp://[fe80::1]/sd")).toEqual({ host: "fe80::1", port: 554 });
	expect(addressOf("nada")).toBeNull();
	expect(addressOf(null)).toBeNull();
});

it("só pergunta se a porta responde, sem enviar nada", async () => {
	let received = 0;
	const server = createServer((socket) => {
		socket.on("data", (data) => (received += data.length));
		socket.on("error", () => {});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	expect(await answers({ host: "127.0.0.1", port })).toBe(true);
	await new Promise((resolve) => server.close(resolve));
	expect(received).toBe(0);
	expect(await answers({ host: "127.0.0.1", port })).toBe(false);
});
