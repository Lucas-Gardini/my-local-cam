import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
let windows: (FloatingWindow & { open: boolean; adjusting: boolean; opacity: number })[];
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
		fadeable: true,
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
				place(bounds: typeof area | undefined) {
					if (bounds) area = bounds;
				},
				opacity: 1,
				fade(value: number) {
					win.opacity = value;
				},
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
const shown = (floating: ReturnType<typeof create>) => floating.state().cameras.map((c) => c.id);
const visible = () => windows.filter((w) => w.open).length;

beforeEach(() => {
	stored = {
		enabled: true,
		toggleShortcut: TOGGLE,
		nextShortcut: NEXT,
		quality: "low",
		audio: false,
		cameraId: null,
		skip: [],
		together: 1,
		rotation: 0,
		opacity: 100,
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
	expect(shown(floating)).toEqual(["a"]);
	press(NEXT);
	expect(shown(floating)).toEqual(["c"]);
	expect(stored.cameraId).toBe("c");
	press(NEXT);
	expect(shown(floating)).toEqual(["a"]);
});

it("não troca a câmera com a janela escondida", () => {
	create();
	press(NEXT);
	expect(stored.cameraId).toBeNull();
});

it("usa a primeira câmera quando a última foi removida", () => {
	expect(shown(create({ cameraId: "sumiu" }))).toEqual(["a"]);
	cameras = [];
	expect(shown(create())).toEqual([]);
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

it("pelo teclado, move e redimensiona só durante o ajuste, sem passar do mínimo", () => {
	const floating = create();
	press(TOGGLE);
	floating.nudge(16, 0, false);
	expect(area).toEqual({ x: 1, y: 2, width: 300, height: 200 });
	floating.adjust(true);
	floating.nudge(16, -16, false);
	floating.nudge(-16, 16, true);
	expect(area).toEqual({ x: 17, y: -14, width: 284, height: 216 });
	for (let i = 0; i < 20; i++) floating.nudge(-16, -16, true);
	expect(area).toEqual({ x: 17, y: -14, width: 200, height: 112 });
	floating.adjust(false);
	expect(stored.bounds).toEqual(area);
});

describe("várias câmeras", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		cameras = ["a", "b", "c", "d", "e"].map((id) => camera(id));
	});
	afterEach(() => void vi.useRealTimers());

	it("passa de grupo em grupo, com o que sobrar no último", () => {
		const floating = create({ together: 2 });
		press(TOGGLE);
		const seen = [shown(floating)];
		for (let i = 0; i < 3; i++) {
			press(NEXT);
			seen.push(shown(floating));
		}
		expect(seen).toEqual([["a", "b"], ["c", "d"], ["e"], ["a", "b"]]);
	});

	it("mostra só as escolhidas, e uma câmera nova participa", () => {
		const floating = create({ skip: ["a", "c"], together: 4 });
		expect(shown(floating)).toEqual(["b", "d", "e"]);
		cameras.push(camera("nova"));
		expect(shown(floating)).toEqual(["b", "d", "e", "nova"]);
	});

	it("sem nenhuma escolhida, não mostra uma que ficou de fora", () => {
		expect(shown(create({ skip: ["a", "b", "c", "d", "e"], cameraId: "a" }))).toEqual([]);
	});

	it("aumentar o grupo mantém na tela a câmera atual", () => {
		const floating = create({ cameraId: "d" });
		floating.update({ together: 3 });
		expect(shown(floating)).toEqual(["d", "e"]);
	});

	it("roda sozinha sem gravar em disco, só enquanto está na tela", () => {
		const floating = create({ rotation: 10 });
		vi.advanceTimersByTime(60_000);
		expect(shown(floating)).toEqual(["a"]);
		press(TOGGLE);
		vi.advanceTimersByTime(20_000);
		expect(shown(floating)).toEqual(["c"]);
		expect(stored.cameraId).toBeNull();
		press(TOGGLE);
		vi.advanceTimersByTime(60_000);
		expect(shown(floating)).toEqual(["c"]);
	});

	it("o atalho recomeça a contagem", () => {
		const floating = create({ rotation: 10 });
		press(TOGGLE);
		vi.advanceTimersByTime(9_000);
		press(NEXT);
		vi.advanceTimersByTime(9_000);
		expect(shown(floating)).toEqual(["b"]);
		vi.advanceTimersByTime(1_000);
		expect(shown(floating)).toEqual(["c"]);
	});

	it("não roda durante o ajuste e obedece a um novo intervalo", () => {
		const floating = create({ rotation: 10 });
		press(TOGGLE);
		floating.adjust(true);
		vi.advanceTimersByTime(30_000);
		expect(shown(floating)).toEqual(["a"]);
		floating.adjust(false);
		floating.update({ rotation: 5 });
		vi.advanceTimersByTime(5_000);
		expect(shown(floating)).toEqual(["b"]);
		floating.update({ rotation: 0 });
		vi.advanceTimersByTime(60_000);
		expect(shown(floating)).toEqual(["b"]);
	});

	it("para de rodar ao encerrar", () => {
		create({ rotation: 5 }).dispose();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("aplica a transparência ao abrir e ao mudar", () => {
		const floating = create({ opacity: 60 });
		press(TOGGLE);
		expect(windows[0].opacity).toBe(0.6);
		floating.update({ opacity: 80 });
		expect(windows[0].opacity).toBe(0.8);
	});
});
