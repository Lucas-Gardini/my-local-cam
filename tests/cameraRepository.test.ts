import { beforeEach, expect, it, vi } from "vitest";
import type { Camera } from "@shared/camera.types";
import {
	checkCamera,
	createCamera,
	importCameras,
	updateCamera,
	updateDevice,
	listDvrChannels,
	testCameraInput,
	removeCamera,
	toViewModel,
	invalidateCameraSources,
	getEditableFields,
	reconnectCamera,
	listResolvedCameras,
	setCameraEnabled,
	setCameraOrientation,
	confirmMove,
	findAgain,
	identifyCameras,
	searchDevices,
	reorderCameras,
} from "../src/main/cameras/cameraRepository";
import { registerCameraHandlers } from "../src/main/ipc/cameraHandlers";
import { stopCameraOperations } from "../src/main/cameras/devices";

const { probe, sync, handlers, bridge, search, identify, usbCapture } = vi.hoisted(() => ({
	search: vi.fn(),
	identify: vi.fn(),
	bridge: { state: "ready" },
	probe: vi.fn(),
	sync: vi.fn(),
	handlers: new Map(),
	usbCapture: { mode: "ffmpeg" as "v4l2" | "ffmpeg" | "missing" },
}));
let cameras: Camera[] = [];
let revision = 0;
vi.mock("../src/main/storage/applicationStore", () => ({
	applicationStore: {
		getCameras: () => structuredClone(cameras),
		setCameras: (next: Camera[]) => {
			cameras = next;
			revision++;
		},
		getCameraRevision: () => revision,
		getLayouts: () => [],
		getSelectedLayoutId: () => null,
		importPlaintext: (data: { cameras: Camera[] }) => {
			cameras = data.cameras;
			revision++;
		},
		removeCamera: (id: string) => {
			cameras = cameras.filter((c) => c.id !== id);
			revision++;
		},
	},
}));
vi.mock("../src/main/bridge/go2rtcService", () => ({
	go2rtcService: {
		probe,
		getStatus: () => bridge,
		getUsbCaptureStatus: async () =>
			usbCapture.mode === "missing"
				? { available: false, mode: "missing", message: "ffmpeg não instalado" }
				: { available: true, mode: usbCapture.mode },
		getCachedUsbMode: () => usbCapture.mode,
	},
}));
vi.mock("../src/main/cameras/discovery", () => ({ search, identify, cancelDiscovery: vi.fn() }));
vi.mock("../src/main/ipc/windowHandlers", () => ({ notify: vi.fn() }));
vi.mock("../src/main/ipc/bridgeHandlers", () => ({
	syncBridge: sync,
	restartBridge: sync,
}));
vi.mock("../src/main/ipc/lock", () => ({ assertUnlocked: vi.fn() }));
vi.mock("../src/main/ipc/guard", () => ({
	assertUnlocked: vi.fn(),
	guarded: { handle: (key: string, f: unknown) => handlers.set(key, f) },
}));
vi.mock("../src/main/commands", () => ({
	commands: { handle: (key: string, f: unknown) => handlers.set(key, f) },
}));
vi.mock("electron", () => ({
	ipcMain: { handle: (key: string, f: unknown) => handlers.set(key, f) },
}));
const input = {
	name: "Porta",
	xaddrs: "http://cam",
	username: "ana",
	password: "key",
	lowQualityUrl: "rtsp://cam/sd",
	highQualityUrl: "rtsp://cam/hd",
};
beforeEach(() => {
	cameras = [];
	bridge.state = "ready";
	search.mockReset().mockResolvedValue([]);
	identify.mockReset().mockResolvedValue(new Map());
	probe.mockReset().mockResolvedValue({ ok: true });
});
it("retains embedded credentials and sensitive query fields on rename, test and reconnect", async () => {
	const source = "rtsp://u:hidden@cam/stream?channel=1&password=secret";
	const camera = await createCamera({
		...input,
		xaddrs: "",
		username: "",
		password: "",
		lowQualityUrl: source,
		highQualityUrl: source,
	});
	const { id } = camera;
	const before = toViewModel(camera);
	const editable = getEditableFields(id);
	expect(editable.lowQualityUrl).toEqual("rtsp://cam/stream?channel=1");
	const renamed = await updateCamera(id, {
		...editable,
		name: "Sala",
		password: "",
	});
	expect(renamed.lowQualitySource).toBe(source);
	expect(toViewModel(renamed)).toEqual({ ...before, name: "Sala" });
	await testCameraInput({ ...editable, password: "" }, id);
	expect(probe).toHaveBeenCalledWith(source, true);
	expect((await reconnectCamera(id)).lowQualitySource).toBe(source);
});
it("retains embedded RTSP credentials across a path change only at the same destination", async () => {
	const source = "rtsp://u:hidden@cam/stream";
	const { id } = await createCamera({
		...input,
		username: "",
		password: "",
		lowQualityUrl: source,
		highQualityUrl: source,
	});
	const edit = {
		...getEditableFields(id),
		password: "",
		lowQualityUrl: "rtsp://cam/other",
	};
	expect((await updateCamera(id, edit)).lowQualitySource).toBe("rtsp://u:hidden@cam/other");
	await expect(updateCamera(id, { ...edit, lowQualityUrl: "rtsp://other/stream" })).rejects.toThrow(/senha/i);
});
it("does not commit a resolution after lock even when already unlocked again", async () => {
	const pending = createCamera(input);
	await stopCameraOperations();
	await expect(pending).rejects.toThrow();
	expect(cameras).toEqual([]);
});
it("does not apply late edits after a restore reusing the same ID", async () => {
	const { id } = await createCamera(input);
	const pending = updateCamera(id, { ...input, name: "A" });
	invalidateCameraSources();
	await expect(pending).rejects.toThrow();
	expect(cameras[0].name).toBe("Porta");
});
it("does not resurrect an entry removed while resolving", async () => {
	const { id } = await createCamera(input);
	const edit = updateCamera(id, { ...input, lowQualityUrl: "rtsp://cam/b" });
	removeCamera(id);
	await expect(edit).rejects.toThrow();
	expect(cameras).toEqual([]);
});
it("preserves unrelated concurrent edits", async () => {
	const first = await createCamera(input),
		second = await createCamera(input);
	await Promise.all([
		updateCamera(first.id, { ...input, name: "A" }),
		updateCamera(second.id, { ...input, name: "B" }),
	]);
	expect(cameras.map((c) => c.name)).toEqual(["A", "B"]);
});
it("checks independent HD and SD with a retained password", async () => {
	const { id } = await createCamera(input);
	probe.mockResolvedValueOnce({ ok: false, reason: "timeout" });
	const result = await testCameraInput({ ...input, password: "", lowQualityUrl: "rtsp://CAM:554/sd" }, id);
	expect(probe).toHaveBeenCalledTimes(2);
	expect(probe).toHaveBeenCalledWith("rtsp://ana:key@cam/hd", true);
	expect(result.ok).toBe(false);
	expect(result.message).toMatch(/SD.*tempo/i);
});
it("deduplicates identical sources", async () => {
	await testCameraInput({ ...input, highQualityUrl: "" });
	expect(probe).toHaveBeenCalledTimes(1);
});
it.each([
	{ username: "other" },
	{ lowQualityUrl: "rtsp://cam:551/sd" },
	{ highQualityUrl: "rtsp://else/hd" },
	{ xaddrs: "xm://cam:554/:1" },
])("blocks reuse at changed destination %o", async (change) => {
	const { id } = await createCamera(input);
	const edit = { ...input, password: "", ...change };
	expect((await testCameraInput(edit, id)).ok).toBe(false);
	await expect(updateCamera(id, edit)).rejects.toThrow(/senha/i);
	expect(probe).not.toHaveBeenCalled();
});
it("changes only the affected stream and invalidates both on restore", async () => {
	const cam = await createCamera(input),
		before = toViewModel(cam);
	const after = toViewModel(await updateCamera(cam.id, { ...input, highQualityUrl: "rtsp://cam/new" }));
	expect(after.lowStreamName).toBe(before.lowStreamName);
	expect(after.highStreamName).not.toBe(before.highStreamName);
	invalidateCameraSources();
	expect(toViewModel(cameras[0]).lowStreamName).not.toBe(after.lowStreamName);
});
it("reports committed media-pending creation and retries without duplicate", async () => {
	registerCameraHandlers();
	sync.mockRejectedValueOnce(new Error("offline"));
	const result = await handlers.get("cameras:create")({}, input);
	expect(result).toMatchObject({ state: "pending", id: cameras[0].id });
	expect(await handlers.get("cameras:sync")({})).toBe(true);
	expect(cameras).toHaveLength(1);
});

it("uma senha recusada aponta os outros canais do mesmo aparelho com a mesma senha", async () => {
	registerCameraHandlers();
	const channel = { ...input, xaddrs: "xm://10.0.0.5:34567/:0", lowQualityUrl: "", highQualityUrl: "" };
	const first = await createCamera(channel);
	const second = await createCamera({ ...channel, xaddrs: "xm://10.0.0.5:34567/:1" });
	await createCamera({ ...channel, xaddrs: "xm://10.0.0.5:34567/:2", password: "outra" });
	await createCamera({ ...channel, xaddrs: "xm://10.0.0.6:34567/:0" });
	probe.mockResolvedValueOnce({ ok: false, reason: "authentication" });
	const { refused } = await handlers.get("cameras:check")({}, first.id);
	expect(refused).toEqual([first.id, second.id]);
});

it("indica a posição de cada câmera que falhou na importação", async () => {
	const item = {
		name: "Porta",
		username: "",
		password: "",
		low_quality_url: "rtsp://cam/sd",
		high_quality_url: "rtsp://cam/hd",
	};
	const result = await importCameras([
		{ ...item, xaddrs: "http://cam" },
		{ ...item, xaddrs: "xm://", low_quality_url: "", high_quality_url: "" },
	]);
	expect(result).toMatchObject({ imported: 1, skipped: 1, errors: [{ index: 1, name: "Porta" }] });
	expect(cameras).toHaveLength(1);
});

it("verifica a fonte salva sem resolver o cadastro de novo", async () => {
	registerCameraHandlers();
	const { id } = await createCamera(input);
	const check = () => handlers.get("cameras:check")({}, id);
	expect(await check()).toEqual({ ok: true, message: "conectada" });
	expect(probe).toHaveBeenCalledWith("rtsp://ana:key@cam/sd", false);
	expect(probe).toHaveBeenCalledTimes(1);
	probe.mockResolvedValueOnce({ ok: false, reason: "authentication" });
	expect(await check()).toEqual({ ok: false, message: "autenticação recusada", refused: [expect.stringMatching(/^porta-/)] });
});
it("não acusa a câmera quando o bridge está fora do ar", async () => {
	registerCameraHandlers();
	const { id } = await createCamera(input);
	bridge.state = "error";
	await expect(handlers.get("cameras:check")({}, id)).rejects.toThrow();
	bridge.state = "ready";
	probe.mockImplementationOnce(async () => {
		bridge.state = "error";
		return { ok: false, reason: "unavailable" };
	});
	await expect(handlers.get("cameras:check")({}, id)).rejects.toThrow();
});
it("desfaz a remoção com a senha, sem enviá-la à interface", async () => {
	registerCameraHandlers();
	const { id } = await createCamera(input);
	const before = structuredClone(cameras);
	await handlers.get("cameras:remove")({}, id);
	expect(cameras).toEqual([]);
	const result = await handlers.get("cameras:restore")({}, id);
	expect(result).toEqual({ id, state: "saved" });
	expect(cameras).toEqual(before);
	expect(await handlers.get("cameras:restore")({}, id)).toMatchObject({ state: "rejected" });
});
it("esquece a câmera removida ao bloquear ou restaurar um backup", async () => {
	registerCameraHandlers();
	const { id } = await createCamera(input);
	await handlers.get("cameras:remove")({}, id);
	invalidateCameraSources();
	expect(await handlers.get("cameras:restore")({}, id)).toMatchObject({ state: "rejected" });
});

const dvr = (channel: number, extra = {}) => ({
	name: `Canal ${channel}`,
	xaddrs: `xm://dvr:34567/:${channel}`,
	username: "admin",
	password: "antiga",
	lowQualityUrl: "",
	highQualityUrl: "",
	...extra,
});
it("mudar a senha de um canal atualiza os outros canais do mesmo DVR", async () => {
	const first = await createCamera(dvr(0));
	const second = await createCamera(dvr(1));
	const otherDvr = await createCamera(dvr(0, { xaddrs: "xm://outro:34567/:0" }));
	const otherUser = await createCamera(dvr(2, { username: "ana" }));
	const { alsoUpdated } = await updateDevice(first.id, { ...dvr(0), password: "n@va:1" });
	expect(alsoUpdated).toBe(1);
	const now = (id: string) => cameras.find((camera) => camera.id === id);
	expect(now(second.id)?.password).toBe("n@va:1");
	expect(now(second.id)?.lowQualitySource).toBe("dvrip://admin:n%40va%3A1@dvr:34567?channel=1&subtype=1");
	expect(now(otherDvr.id)).toEqual(otherDvr);
	expect(now(otherUser.id)).toEqual(otherUser);
});
it("em RTSP troca a senha dentro das URLs e só no mesmo aparelho", async () => {
	const rtsp = (channel: number, host = "nvr") => ({
		name: `R${channel}`,
		xaddrs: "",
		username: "admin",
		password: "antiga",
		lowQualityUrl: `rtsp://${host}/Streaming/Channels/${channel}02`,
		highQualityUrl: `rtsp://${host}/Streaming/Channels/${channel}01`,
	});
	const first = await createCamera(rtsp(1));
	await createCamera(rtsp(2));
	await createCamera(rtsp(3, "outro"));
	expect((await updateDevice(first.id, { ...rtsp(1), password: "b/c" })).alsoUpdated).toBe(1);
	expect(cameras.map((camera) => camera.highQualitySource)).toEqual([
		"rtsp://admin:b%2Fc@nvr/Streaming/Channels/101",
		"rtsp://admin:b%2Fc@nvr/Streaming/Channels/201",
		"rtsp://admin:antiga@outro/Streaming/Channels/301",
	]);
});
it("mudar só o nome ou mover a câmera para outro aparelho não mexe nas outras", async () => {
	const first = await createCamera(dvr(0));
	const second = await createCamera(dvr(1));
	expect((await updateDevice(first.id, { ...dvr(0), name: "Portão", password: "" })).alsoUpdated).toBe(0);
	const moved = dvr(0, { xaddrs: "xm://novo:34567/:0", password: "nova" });
	expect((await updateDevice(first.id, moved)).alsoUpdated).toBe(0);
	expect(cameras.find((camera) => camera.id === second.id)).toEqual(second);
});
it("lista os canais do DVR e marca os que já foram cadastrados", async () => {
	await createCamera(dvr(1));
	expect(await listDvrChannels({ xaddrs: "xm://DVR:34567/:0", username: "admin", password: "x", count: 3 })).toEqual([
		{ channel: 1, xaddrs: "xm://DVR:34567/:0", registered: false },
		{ channel: 2, xaddrs: "xm://DVR:34567/:1", registered: true },
		{ channel: 3, xaddrs: "xm://DVR:34567/:2", registered: false },
	]);
});
it("testa um canal só em SD e avisa quando a senha é recusada", async () => {
	expect((await testCameraInput(dvr(0), undefined, true)).ok).toBe(true);
	expect(probe).toHaveBeenCalledTimes(1);
	probe.mockResolvedValue({ ok: false, reason: "authentication" });
	expect((await testCameraInput(dvr(0), undefined, true)).status).toBe("authentication-error");
});
it("pausar tira a câmera do serviço de vídeo e ativar traz de volta com a mesma senha", async () => {
	const { id } = await createCamera(input);
	const other = await createCamera({ ...input, name: "Sala" });
	const before = toViewModel(cameras[0]);
	setCameraEnabled(id, false);
	expect(listResolvedCameras().map((camera) => camera.id)).toEqual([other.id]);
	expect(toViewModel(cameras[0])).toMatchObject({ id, enabled: false });
	expect(getEditableFields(id).enabled).toBe(false);
	setCameraEnabled(id, true);
	expect(listResolvedCameras()).toHaveLength(2);
	expect(cameras[0].password).toBe("key");
	// The old address must not open again.
	expect(toViewModel(cameras[0]).lowStreamName).not.toBe(before.lowStreamName);
	expect(() => setCameraEnabled("outra", false)).toThrow();
});
it("girar vale só para a câmera escolhida e não mexe na conexão", async () => {
	const first = await createCamera(input);
	const second = await createCamera(input);
	expect(toViewModel(first).orientation).toEqual({ rotation: 0, mirrored: false });
	const before = toViewModel(first);
	setCameraOrientation(first.id, { rotation: 90, mirrored: true });
	expect(toViewModel(cameras[0])).toEqual({ ...before, orientation: { rotation: 90, mirrored: true } });
	expect(cameras[1]).toEqual(second);
	const edited = await updateCamera(first.id, { ...input, lowQualityUrl: "rtsp://cam/novo" });
	expect(edited.orientation).toEqual({ rotation: 90, mirrored: true });
});
it("a ordem nova precisa ter exatamente as câmeras cadastradas", async () => {
	const ids: string[] = [];
	for (const name of ["A", "B", "C"]) ids.push((await createCamera({ ...input, name })).id);
	reorderCameras([ids[2], ids[0], ids[1]]);
	expect(cameras.map((camera) => camera.name)).toEqual(["C", "A", "B"]);
	for (const wrong of [[ids[0], ids[1]], [ids[0], ids[0], ids[1]], [...ids, "outra"]])
		expect(() => reorderCameras(wrong)).toThrow(/lista/i);
	expect(cameras.map((camera) => camera.name)).toEqual(["C", "A", "B"]);
});
it("o teste mostra SD e HD, e avisa quando são a mesma transmissão", async () => {
	const picture = (codec: string) => ({ codec, frame: new Uint8Array([1]) });
	probe.mockResolvedValueOnce({ ok: true, picture: picture("H.264") });
	probe.mockResolvedValueOnce({ ok: true, picture: picture("H.265") });
	const both = await testCameraInput(input);
	expect(both).toMatchObject({ ok: true, same: false, low: picture("H.264"), high: picture("H.265") });
	probe.mockResolvedValueOnce({ ok: true, picture: picture("H.264") });
	const single = await testCameraInput({ ...input, highQualityUrl: "" });
	expect(single).toMatchObject({ ok: true, same: true, low: picture("H.264"), high: picture("H.264") });
	expect(probe).toHaveBeenCalledTimes(3);
});
it("a busca de canais do DVR não pede imagem", async () => {
	const result = await testCameraInput(input, undefined, true);
	expect(probe).toHaveBeenCalledWith("rtsp://ana:key@cam/sd", false);
	expect(result).not.toHaveProperty("low");
});
const lan = (host: string, extra = {}) => ({
	...input,
	xaddrs: "",
	lowQualityUrl: `rtsp://${host}/sd`,
	highQualityUrl: `rtsp://${host}/hd`,
	...extra,
});
const seen = (host: string, deviceId: string | null = "urn:a") => ({
	kind: "onvif",
	host,
	address: `http://${host}/onvif`,
	name: "IPC",
	model: null,
	channels: null,
	deviceId,
});
it("a busca marca as cadastradas, sem entregar o identificador à tela", async () => {
	await createCamera(lan("192.168.0.5", { name: "Portão" }));
	search.mockResolvedValue([seen("192.168.0.5"), seen("192.168.0.6", "urn:b")]);
	const found = await searchDevices();
	expect(found.map(({ host, registered }) => [host, registered])).toEqual([["192.168.0.5", ["Portão"]], ["192.168.0.6", []]]);
	expect(JSON.stringify(found)).not.toContain("urn:");
	expect(cameras[0].deviceId).toBe("urn:a");
	expect(toViewModel(cameras[0]).findable).toBe(true);
});
it("aprende o identificador uma vez e não troca pelo de outro aparelho", async () => {
	const { updatedAt } = await createCamera(lan("192.168.0.5"));
	identify.mockResolvedValueOnce(new Map([["192.168.0.5", "urn:a"]]));
	expect(await identifyCameras()).toBe(true);
	expect(cameras[0]).toMatchObject({ deviceId: "urn:a", updatedAt });
	expect(await identifyCameras()).toBe(false);
	expect(identify).toHaveBeenLastCalledWith([]);
	search.mockResolvedValue([seen("192.168.0.5", "urn:intruso")]);
	await searchDevices();
	expect(cameras[0].deviceId).toBe("urn:a");
});
it("esquece o identificador quando o endereço é trocado à mão", async () => {
	const { id } = await createCamera(lan("192.168.0.5"));
	search.mockResolvedValue([seen("192.168.0.5")]);
	await searchDevices();
	expect((await updateCamera(id, lan("192.168.0.5", { lowQualityUrl: "rtsp://192.168.0.5/outra" }))).deviceId).toBe("urn:a");
	expect((await updateCamera(id, lan("192.168.0.8"))).deviceId).toBeUndefined();
});
it("reencontra a câmera e só troca o endereço depois da confirmação, com os outros canais", async () => {
	const { id } = await createCamera(lan("192.168.0.5", { name: "Um" }));
	await createCamera(lan("192.168.0.5", { name: "Dois" }));
	await createCamera(lan("192.168.0.7", { name: "Outra" }));
	search.mockResolvedValueOnce([seen("192.168.0.5")]);
	await searchDevices();
	const before = structuredClone(cameras);
	search.mockResolvedValueOnce([seen("192.168.0.9")]);
	expect(await findAgain(id)).toEqual({ state: "moved", from: "192.168.0.5", to: "192.168.0.9", others: ["Dois"] });
	expect(cameras).toEqual(before);
	expect(probe).not.toHaveBeenCalled();
	expect(() => confirmMove(id, "192.168.0.66")).toThrow(/de novo/i);
	expect(cameras).toEqual(before);
	expect(confirmMove(id, "192.168.0.9")).toBe(1);
	expect(cameras.map((camera) => camera.lowQualitySource)).toEqual([
		"rtsp://ana:key@192.168.0.9/sd",
		"rtsp://ana:key@192.168.0.9/sd",
		"rtsp://ana:key@192.168.0.7/sd",
	]);
	expect(cameras[0]).toMatchObject({ id, name: "Um", deviceId: "urn:a" });
	expect(() => confirmMove(id, "192.168.0.9")).toThrow(/de novo/i);
});
it("bloquear o app descarta a sugestão de troca", async () => {
	const { id } = await createCamera(lan("192.168.0.5"));
	search.mockResolvedValueOnce([seen("192.168.0.5")]);
	await searchDevices();
	search.mockResolvedValueOnce([seen("192.168.0.9")]);
	await findAgain(id);
	invalidateCameraSources();
	expect(() => confirmMove(id, "192.168.0.9")).toThrow(/de novo/i);
});

it("strips and retains sensitive query params on http cameras", async () => {
	const source = "http://u:hidden@cam/mjpeg?stream=1&pwd=secret";
	const camera = await createCamera({
		name: "ESP32",
		xaddrs: "",
		username: "",
		password: "",
		lowQualityUrl: source,
		highQualityUrl: source,
	});
	const editable = getEditableFields(camera.id);
	expect(editable.lowQualityUrl).toBe("http://cam/mjpeg?stream=1");
	expect(editable.highQualityUrl).toBe("http://cam/mjpeg?stream=1");
	const updated = await updateCamera(camera.id, { ...editable, name: "ESP32 Renovada", password: "" });
	expect(updated.lowQualitySource).toBe(source);
	expect(updated.highQualitySource).toBe(source);
});

it("omits generated URLs on edit for tapo and usb cameras", async () => {
	const tapo = await createCamera({
		name: "Tapo",
		xaddrs: "tapo://192.168.0.50",
		username: "admin",
		password: "ABC",
		lowQualityUrl: "",
		highQualityUrl: "",
	});
	expect(getEditableFields(tapo.id)).toMatchObject({
		xaddrs: "tapo://192.168.0.50",
		username: "admin",
		lowQualityUrl: "",
		highQualityUrl: "",
	});
	const usb = await createCamera({
		name: "Webcam",
		xaddrs: "usb://0",
		username: "",
		password: "",
		lowQualityUrl: "",
		highQualityUrl: "",
	});
	expect(getEditableFields(usb.id)).toMatchObject({
		xaddrs: "usb://0",
		username: "",
		lowQualityUrl: "",
		highQualityUrl: "",
	});
});

it("allows saving and importing usb cameras without ffmpeg and surfaces ffmpeg não instalado", async () => {
	usbCapture.mode = "missing";
	try {
		const usb = await createCamera({
			name: "Webcam",
			xaddrs: "usb://0",
			username: "",
			password: "",
			lowQualityUrl: "",
			highQualityUrl: "",
		});
		const imported = await importCameras([
			{ name: "Webcam 2", xaddrs: "usb://1", username: "", password: "", low_quality_url: "", high_quality_url: "" },
		]);
		expect(imported.imported).toBe(1);
		expect(toViewModel(usb).captureUnavailable).toBe("ffmpeg-missing");
		expect(await checkCamera(usb.id)).toMatchObject({
			ok: false,
			message: expect.stringContaining("ffmpeg não instalado"),
		});
		expect(
			await testCameraInput({
				name: "Webcam",
				xaddrs: "usb://0",
				username: "",
				password: "",
				lowQualityUrl: "",
				highQualityUrl: "",
			}),
		).toMatchObject({
			ok: false,
			status: "invalid-source",
			message: expect.stringContaining("ffmpeg não instalado"),
		});
		expect(probe).not.toHaveBeenCalled();
	} finally {
		usbCapture.mode = "ffmpeg";
	}
});
