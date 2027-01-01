import { t } from "@shared/i18n";
import type { SavedDay } from "@shared/savedRecordings";
import { type Catalog, dayOf } from "./catalog";
import type { Protections } from "./protections";

/** Closing a file more often than this would leave the disk full of small ones. */
const MIN_PIECE = 10_000;

interface Dependencies {
	/** Of the disks in use. */
	catalogs(): Catalog[];
	protections: Protections;
	/** The file still being recorded. */
	current(camera: string): { from: number } | null;
	/** Ends that file at the next complete frame. */
	cut(camera: string): Promise<void>;
	now?(): number;
}

/** What was recorded, for whoever watches it. No path of the server goes out or comes in. */
export function createSaved({ catalogs, protections, current, cut, now = Date.now }: Dependencies) {
	const cutting = new Map<string, Promise<void>>();
	const list = (camera: string, from?: number, to?: number) =>
		catalogs()
			.flatMap((catalog) => catalog.list(camera, from, to))
			.sort((a, b) => a.from - b.from);

	async function finish(camera: string): Promise<void> {
		const open = current(camera);
		if (!open || now() - open.from < MIN_PIECE) return;
		const running = cutting.get(camera) ?? cut(camera).finally(() => cutting.delete(camera));
		cutting.set(camera, running);
		await running;
	}
	return {
		day(camera: string, day: string): SavedDay {
			const [year, month, date] = day.split("-").map(Number);
			const start = new Date(year, month - 1, date).getTime();
			const end = new Date(year, month - 1, date + 1).getTime();
			const open = current(camera);
			const oldest = Math.min(...catalogs().map((catalog) => catalog.list(camera)[0]?.from ?? Number.POSITIVE_INFINITY));
			return {
				day,
				today: dayOf(now()),
				start,
				end,
				now: now(),
				pieces: list(camera, start, end).map(({ file, from, to, size, video, audio }) => ({ file, from, to, size, video, audio })),
				protections: protections.list(camera, start, end),
				recordingFrom: open && open.from < end && now() > start ? open.from : null,
				oldest: Number.isFinite(oldest) ? dayOf(oldest) : null,
			};
		},
		/** Null for anything that is not in the catalog of that camera. */
		find(camera: string, file: string): string | null {
			for (const catalog of catalogs()) {
				const segment = catalog.list(camera).find((entry) => entry.file === file);
				if (segment) return catalog.path(segment);
			}
			return null;
		},
		cut: finish,
		async protect(camera: string, from: number, to: number): Promise<void> {
			if (!(from < to)) throw new Error(t("Escolha um início antes do fim."));
			const open = current(camera);
			if (open && to > open.from) await finish(camera);
			protections.add(camera, from, to);
		},
	};
}
export type Saved = ReturnType<typeof createSaved>;
