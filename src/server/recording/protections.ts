import { randomUUID } from "node:crypto";
import type { Protection } from "@shared/savedRecordings";
import { t } from "@shared/i18n";
import type { Catalog, Segment } from "./catalog";

/** Of each disk. The rest must be free to be replaced, or the recording would stop. */
const SHARE = 0.25;
const MAX_PERIODS = 1000;

interface Dependencies {
	read(): Protection[];
	write(protections: Protection[]): void;
	disks(): { name: string; catalog: Catalog | null; capacity: number }[];
}

/** Periods that the cleaning leaves alone, until the user lets them go. */
export function createProtections({ read, write, disks }: Dependencies) {
	const covers = (list: Protection[], { camera, from, to }: Pick<Segment, "camera" | "from" | "to">) =>
		list.some((period) => period.camera === camera && period.from < to && period.to > from);
	return {
		isProtected: (segment: Segment) => covers(read(), segment),
		list: (camera: string, from: number, to: number) =>
			read().filter((period) => period.camera === camera && period.from < to && period.to > from),
		add(camera: string, from: number, to: number): void {
			const known = read();
			const next = [...known, { id: randomUUID(), camera, from, to }];
			if (known.length >= MAX_PERIODS) throw new Error(t("Há trechos protegidos demais. Retire a proteção de algum."));
			let found = false;
			for (const { name, catalog, capacity } of disks()) {
				if (!catalog?.list(camera, from, to).length) continue;
				found = true;
				const size = catalog.all().reduce((total, segment) => total + (covers(next, segment) ? segment.size : 0), 0);
				if (size > capacity * SHARE)
					throw new Error(t("Os trechos protegidos já ocupam o máximo de 25% do disco {0}. Retire a proteção de algum ou salve o vídeo no computador.", name));
			}
			if (!found) throw new Error(t("Não há gravação nesse período."));
			write(next);
		},
		remove(id: string): void {
			write(read().filter((period) => period.id !== id));
		},
	};
}
export type Protections = ReturnType<typeof createProtections>;
