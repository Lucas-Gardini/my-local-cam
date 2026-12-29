import { t } from "@shared/i18n";
import type { OfflineAlerts } from "@shared/settings.types";
import { type Address, addressOf } from "./reach";

export const INTERVAL = 30_000;
/** Longer than this between two checks, the computer was asleep. */
const ASLEEP = INTERVAL * 3;

interface Watched {
	id: string;
	name: string;
	enabled: boolean;
	source: string | null;
}
interface Dependencies {
	cameras(): Watched[];
	settings(): OfflineAlerts;
	isLocked(): boolean;
	reach(address: Address): Promise<boolean>;
	show(title: string, body: string): void;
	now?(): number;
}

const minutes = (value: number) => `${value} ${value === 1 ? t("minuto") : t("minutos")}`;
function list(names: string[]) {
	const rest = names.length - 3;
	return rest > 0 ? t("{0} e mais {1}.", names.slice(0, 3).join(", "), rest) : `${names.join(", ")}.`;
}

export function createOfflineAlerts({ cameras, settings, isLocked, reach, show, now = Date.now }: Dependencies) {
	/** Cameras without an answer. */
	const falls = new Map<string, { since: number; told: boolean }>();
	let last = Number.NEGATIVE_INFINITY;
	let running = false;

	async function check(watched: { camera: Watched; address: Address }[]) {
		// The channels of a DVR share the address, and one question is enough.
		const asked = new Map<string, Promise<boolean>>();
		return Promise.all(
			watched.map(async ({ camera, address }) => {
				const key = `${address.host} ${address.port}`;
				const answer = asked.get(key) ?? reach(address);
				asked.set(key, answer);
				return { camera, ok: await answer };
			}),
		);
	}

	function tellDown(watched: Watched[], time: number) {
		const tolerance = settings().minutes;
		const waiting = watched.flatMap((camera) => {
			const fall = falls.get(camera.id);
			return fall && !fall.told ? [{ camera, fall }] : [];
		});
		const due = waiting.filter(({ fall }) => time - fall.since >= tolerance * 60_000);
		if (!due.length) return;
		// They fell together, but this check caught some of them only in the next round.
		const first = Math.min(...due.map(({ fall }) => fall.since));
		if (waiting.some((entry) => !due.includes(entry) && entry.fall.since - first <= INTERVAL)) return;
		for (const { fall } of due) fall.told = true;
		const names = due.map(({ camera }) => camera.name);
		if (watched.length > 1 && watched.every(({ id }) => falls.get(id)?.told))
			show(t("Nenhuma câmera responde"), t("Verifique a rede ou o gravador."));
		else if (isLocked())
			show(
				names.length === 1 ? t("Uma câmera fora do ar") : t("{0} câmeras fora do ar", names.length),
				t("Desbloqueie o MyLocalCam para ver os detalhes."),
			);
		else if (names.length === 1) show(t("{0} fora do ar", names[0]), t("Sem resposta há {0}.", minutes(tolerance)));
		else show(t("{0} câmeras fora do ar", names.length), list(names));
	}

	function tellBack(back: { camera: Watched; downFor: number }[]) {
		if (!back.length || !settings().back) return;
		const names = back.map(({ camera }) => camera.name);
		const time = t("Ficou fora do ar por {0}.", minutes(Math.max(1, Math.round(back[0].downFor / 60_000))));
		if (isLocked()) show(names.length === 1 ? t("Uma câmera voltou") : t("{0} câmeras voltaram", names.length), "");
		else if (names.length === 1) show(t("{0} voltou", names[0]), time);
		else show(t("{0} câmeras voltaram", names.length), list(names));
	}

	async function run() {
		const chosen = new Set(settings().cameraIds);
		const watched = cameras().flatMap((camera) => {
			const address = camera.enabled && chosen.has(camera.id) ? addressOf(camera.source) : null;
			return address ? [{ camera, address }] : [];
		});
		const ids = new Set(watched.map(({ camera }) => camera.id));
		for (const id of falls.keys()) if (!ids.has(id)) falls.delete(id);
		if (!watched.length) return;

		const results = await check(watched);
		const time = now();
		if (time - last > ASLEEP) for (const [id, fall] of falls) if (!fall.told) falls.delete(id);
		last = time;

		const back: { camera: Watched; downFor: number }[] = [];
		for (const { camera, ok } of results) {
			const fall = falls.get(camera.id);
			if (!ok) {
				if (!fall) falls.set(camera.id, { since: time, told: false });
			} else if (fall) {
				falls.delete(camera.id);
				if (fall.told) back.push({ camera, downFor: time - fall.since });
			}
		}
		tellBack(back);
		tellDown(
			watched.map(({ camera }) => camera),
			time,
		);
	}

	return {
		async tick() {
			if (running) return;
			running = true;
			try {
				await run();
			} finally {
				running = false;
			}
		},
	};
}
