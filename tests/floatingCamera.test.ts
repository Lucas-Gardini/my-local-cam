import { beforeEach, expect, it } from "vitest";
import type { CameraViewModel } from "../src/shared/camera.types";
import type { StoredFloating } from "../src/shared/floating.types";
import { createFloatingCamera, type FloatingWindow } from "../src/main/floating/floatingCamera";

const camera = (id: string, enabled = true): CameraViewModel => ({
	id,
	name: id,
	enabled,
	fitMode: "cover",
	lowStreamName: `${id}_low`,
	highStreamName: `${id}_high`,
});
const TOGGLE = "Control+Shift+F8";
const NEXT = "Control+Shift+F9";

let stored: StoredFloating;
let keys: Map<string, () => void>;
let taken: Set<string>;
let windows: (FloatingWindow & { open: boolean; adjusting: boolean })[];
let cameras: CameraViewModel[];
let locked: boolean;
let area: { x: number; y: number; width: number; height: number };

function create(overrides: Partial<StoredFloating> = {}) {
	stored = { ...stored, ...overrides };
	const floating = createFloatingCamera({
		read: () => stored,
		write: (value) => {
			stored = value;
		},
		cameras: () => cameras,
		isLocked: () => locked,
		changed: () => {},
		shortcuts: {
			register(shortcut, run) {
				if (taken.has(shortcut) || keys.has(shortcut)) return false;
				keys.set(shortcut, run);
				return true;
			},
			unregister: (shortcut) => void keys.delete(shortcut),
		},
		open(_bounds, closed) {
			const win = {
				open: true,
				adjusting: false,
				adjust(on: boolean) {
					win.adjusting = on;
				},
				bounds: () => area,
				place() {},
				close() {
					if (!win.open) return;
					win.open = false;
					closed();
				},
			};
			windows.push(win);
			return win;
		},
	});
	floating.start();
	return floating;
}
const press = (shortcut: string) => keys.get(shortcut)?.();
const visible = () => windows.filter((w) => w.open).length;

beforeEach(() => {
	stored = {
		enabled: true,
		toggleShortcut: TOGGLE,
		nextShortcut: NEXT,
		quality: "low",
		audio: false,
		cameraId: null,
	};
	keys = new Map();
	taken = new Set();
	windows = [];
	cameras = [camera("a"), camera("b", false), camera("c")];
	locked = false;
	area = { x: 1, y: 2, width: 300, height: 200 };
});

it("não registra atalhos enquanto o usuário não ativar", () => {
	const floating = create({ enabled: false });
	expect(keys.size).toBe(0);
	floating.update({ enabled: true });
	expect([...keys.keys()]).toEqual([TOGGLE, NEXT]);
});

it("mostra e esconde com o mesmo atalho, fechando a janela ao esconder", () => {
	create();
	press(TOGGLE);
	expect(visible()).toBe(1);
	press(TOGGLE);
	expect(visible()).toBe(0);
});

it("passa só pelas câmeras ativas e lembra a última", () => {
	const floating = create();
	press(TOGGLE);
	expect(floating.state().camera?.id).toBe("a");
	press(NEXT);
	expect(floating.state().camera?.id).toBe("c");
	expect(stored.cameraId).toBe("c");
	press(NEXT);
	expect(floating.state().camera?.id).toBe("a");
});

it("não troca a câmera com a janela escondida", () => {
	create();
	press(NEXT);
	expect(stored.cameraId).toBeNull();
});

it("usa a primeira câmera quando a última foi removida", () => {
	expect(create({ cameraId: "sumiu" }).state().camera?.id).toBe("a");
	cameras = [];
	expect(create().state().camera).toBeNull();
});

it("não aparece com a sessão bloqueada", () => {
	const floating = create();
	press(TOGGLE);
	locked = true;
	floating.hide();
	press(TOGGLE);
	expect(visible()).toBe(0);
});

it("desativar fecha a janela e libera os atalhos", () => {
	const floating = create();
	press(TOGGLE);
	floating.update({ enabled: false });
	expect(visible()).toBe(0);
	expect(keys.size).toBe(0);
});

it("encerrar fecha a janela, libera os atalhos e não reabre", () => {
	const floating = create();
	const toggle = keys.get(TOGGLE);
	toggle?.();
	floating.dispose();
	toggle?.();
	expect(visible()).toBe(0);
	expect(keys.size).toBe(0);
});

it("avisa qual atalho está em uso e registra outro no lugar", () => {
	taken.add(TOGGLE);
	const floating = create();
	expect(floating.state().unavailable).toEqual(["toggleShortcut"]);
	floating.update({ toggleShortcut: "Control+Shift+F7" });
	expect(floating.state().unavailable).toEqual([]);
	expect([...keys.keys()].sort()).toEqual(["Control+Shift+F7", NEXT]);
});

it("recusa o mesmo atalho para as duas ações sem mudar nada", () => {
	const floating = create();
	expect(() => floating.update({ nextShortcut: TOGGLE })).toThrow(/diferentes/);
	expect(stored.nextShortcut).toBe(NEXT);
	expect(keys.size).toBe(2);
});

it("salva posição e tamanho ao terminar o ajuste e esconde se estava escondida", () => {
	const floating = create();
	floating.adjust(true);
	expect(visible()).toBe(1);
	expect(floating.state().adjusting).toBe(true);
	floating.adjust(false);
	expect(stored.bounds).toEqual(area);
	expect(visible()).toBe(0);
});

it("continua visível depois do ajuste se já estava visível", () => {
	const floating = create();
	press(TOGGLE);
	floating.adjust(true);
	floating.adjust(false);
	expect(visible()).toBe(1);
	expect(windows[0].adjusting).toBe(false);
});

it("esconder pelo atalho durante o ajuste também salva a posição", () => {
	const floating = create();
	floating.adjust(true);
	press(TOGGLE);
	expect(stored.bounds).toEqual(area);
	expect(floating.state().adjusting).toBe(false);
	press(TOGGLE);
	expect(windows[1].adjusting).toBe(false);
});

it("não salva a posição fora do modo de ajuste", () => {
	create();
	press(TOGGLE);
	press(TOGGLE);
	expect(stored.bounds).toBeUndefined();
});

it("não entra em ajuste desativada ou bloqueada", () => {
	const floating = create({ enabled: false });
	floating.adjust(true);
	locked = true;
	floating.update({ enabled: true });
	floating.adjust(true);
	expect(windows).toHaveLength(0);
});

it("informa se a câmera está na tela", () => {
	const floating = create();
	expect(floating.visible()).toBe(false);
	press(TOGGLE);
	expect(floating.visible()).toBe(true);
	press(TOGGLE);
	expect(floating.visible()).toBe(false);
});
