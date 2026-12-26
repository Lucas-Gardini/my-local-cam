import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Camera } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";

vi.mock("electron-store", () => ({
	default: class {
		store: Record<string, unknown>;
		constructor({ defaults }: { defaults: Record<string, unknown> }) {
			this.store = structuredClone(defaults);
		}
		get(key: string) {
			return structuredClone(this.store[key]);
		}
		set(key: string, value: unknown) {
			this.store = { ...this.store, [key]: structuredClone(value) };
		}
	},
}));
vi.mock("../src/main/storage/encryptionService", () => ({
	safeStorageCipher: { encrypt: (text: string) => text, decrypt: (text: string) => text },
}));
import { applicationStore as store } from "../src/main/storage/applicationStore";
import { REMOVAL_WINDOW, removals } from "../src/main/storage/removals";

const camera = (id: string) => ({ id, name: id, password: `senha-${id}`, fitMode: "cover" }) as Camera;
const layout = (id: string, ...cameraIds: string[]): CameraLayout => ({
	id,
	name: id,
	columns: 12,
	rowHeight: 80,
	tiles: cameraIds.map((cameraId, i) => ({ id: id + cameraId, cameraId, x: i * 3, y: i, width: 3, height: 2 })),
	createdAt: "",
	updatedAt: "",
});
const snapshot = () => ({
	cameras: store.getCameras(),
	layouts: store.getLayouts(),
	selected: store.getSelectedLayoutId(),
});
beforeEach(() => {
	vi.useFakeTimers();
	removals.clear();
	store.importPlaintext({
		cameras: ["a", "b", "c"].map(camera),
		layouts: [layout("um", "a", "b", "c"), layout("dois", "b"), layout("tres", "a")],
		selectedLayoutId: "dois",
	});
});
afterEach(() => {
	vi.useRealTimers();
});

it("devolve a câmera, a senha e as posições em todos os layouts", () => {
	const before = snapshot();
	removals.removeCamera("b");
	expect(store.getCameras().map((c) => c.id)).toEqual(["a", "c"]);
	expect(store.getLayouts()[1].tiles).toEqual([]);
	expect(removals.restoreCamera("b")).toBe(true);
	expect(snapshot()).toEqual(before);
	expect(removals.restoreCamera("b")).toBe(false);
});
it("devolve o layout ao mesmo lugar e à seleção", () => {
	const before = snapshot();
	removals.removeLayout("dois");
	expect(store.getSelectedLayoutId()).toBe("um");
	expect(removals.restoreLayout("dois")).toBe(true);
	expect(snapshot()).toEqual(before);
	expect(removals.restoreLayout("dois")).toBe(false);
});
it("não troca o layout escolhido depois da exclusão", () => {
	removals.removeLayout("dois");
	store.setSelectedLayoutId("tres");
	removals.restoreLayout("dois");
	expect(store.getSelectedLayoutId()).toBe("tres");
});
it.each([
	["câmera, layout", true],
	["layout, câmera", false],
])("aceita desfazer câmera e layout em qualquer ordem: remove %s", (_, cameraFirst) => {
	for (const undoCameraFirst of [true, false]) {
		const before = snapshot();
		const remove = [() => removals.removeCamera("b"), () => removals.removeLayout("dois")];
		const undo = [() => removals.restoreCamera("b"), () => removals.restoreLayout("dois")];
		for (const step of cameraFirst ? remove : remove.reverse()) step();
		for (const step of undoCameraFirst ? undo : undo.reverse()) expect(step()).toBe(true);
		expect(snapshot()).toEqual(before);
	}
});
it("guarda os dados só por alguns segundos", () => {
	removals.removeCamera("b");
	removals.removeLayout("um");
	vi.advanceTimersByTime(REMOVAL_WINDOW);
	expect(removals.restoreCamera("b")).toBe(false);
	expect(removals.restoreLayout("um")).toBe(false);
	expect(vi.getTimerCount()).toBe(0);
});
it("mantém o que mudou enquanto dava para desfazer", () => {
	removals.removeCamera("b");
	store.setCameras([...store.getCameras().map((c) => ({ ...c, name: "novo" })), camera("d")]);
	removals.restoreCamera("b");
	expect(store.getCameras().map((c) => [c.id, c.name])).toEqual([
		["a", "novo"],
		["b", "b"],
		["c", "novo"],
		["d", "d"],
	]);
});
