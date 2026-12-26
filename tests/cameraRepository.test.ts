import { beforeEach, expect, it, vi } from "vitest";
import type { Camera } from "@shared/camera.types";
import {
	createCamera,
	importCameras,
	updateCamera,
	testCameraInput,
	removeCamera,
	toViewModel,
	invalidateCameraSources,
	getEditableFields,
	reconnectCamera,
} from "../src/main/cameras/cameraRepository";
import { registerCameraHandlers } from "../src/main/ipc/cameraHandlers";
import { stopCameraOperations } from "../src/main/cameras/devices";

const { probe, sync, handlers, bridge } = vi.hoisted(() => ({
	bridge: { state: "ready" },
	probe: vi.fn(),
	sync: vi.fn(),
	handlers: new Map(),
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
	go2rtcService: { probe, getStatus: () => bridge },
}));
vi.mock("../src/main/ipc/windowHandlers", () => ({ notify: vi.fn() }));
vi.mock("../src/main/ipc/bridgeHandlers", () => ({
	syncBridge: sync,
	restartBridge: sync,
}));
vi.mock("../src/main/ipc/guard", () => ({
	assertUnlocked: vi.fn(),
	guarded: { handle: (key: string, f: unknown) => handlers.set(key, f) },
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
	expect(probe).toHaveBeenCalledWith(source);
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
	expect(probe).toHaveBeenCalledWith("rtsp://ana:key@cam/hd");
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
	expect(probe).toHaveBeenCalledWith("rtsp://ana:key@cam/sd");
	expect(probe).toHaveBeenCalledTimes(1);
	probe.mockResolvedValueOnce({ ok: false, reason: "authentication" });
	expect(await check()).toEqual({ ok: false, message: "autenticação recusada" });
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
