export interface PlaceableDisk {
	name: string;
	capacity: number;
	reserve: boolean;
}
export interface PlaceableCamera {
	id: string;
	/** Null is automatic. */
	disk: string | null;
}

/**
 * Where each camera records now. It depends only on the lists, so nothing moves by itself: each automatic
 * camera goes to the disk with the most space for each camera it would have. When a disk fails, its
 * cameras go to the reserve, or to the others, and come back with it.
 */
export function place(cameras: PlaceableCamera[], disks: PlaceableDisk[], healthy: Set<string>): Map<string, string | null> {
	const load = new Map<string, number>();
	const chosen = new Map<string, string | null>();
	const put = (id: string, name: string | null) => {
		chosen.set(id, name);
		if (name) load.set(name, (load.get(name) ?? 0) + 1);
	};
	const best = (options: PlaceableDisk[]) => {
		const room = ({ name, capacity }: PlaceableDisk) => capacity / ((load.get(name) ?? 0) + 1);
		return options.toSorted((a, b) => room(b) - room(a) || (a.name < b.name ? -1 : 1))[0]?.name ?? null;
	};
	const ordered = cameras.toSorted((a, b) => (a.id < b.id ? -1 : 1));
	const isFixed = ({ disk }: PlaceableCamera) => disks.some(({ name }) => name === disk);
	const main = disks.filter(({ reserve }) => !reserve);

	for (const camera of ordered) if (isFixed(camera)) put(camera.id, camera.disk);
	for (const camera of ordered) if (!isFixed(camera)) put(camera.id, best(main.length ? main : disks));

	const working = disks.filter(({ name }) => healthy.has(name));
	const reserves = working.filter(({ reserve }) => reserve);
	for (const { id } of ordered) {
		const wanted = chosen.get(id);
		if (wanted && !healthy.has(wanted)) put(id, best(reserves.length ? reserves : working));
	}
	return chosen;
}
