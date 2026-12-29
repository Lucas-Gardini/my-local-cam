import { t } from "@shared/i18n";
type Entry = { id: string };
function ids(items: Entry[]) {
	const result = new Set(items.map((x) => x.id));
	if (result.size !== items.length || items.some((x) => !x.id.trim()))
		throw new Error(t("Identificadores vazios ou duplicados."));
	return result;
}
export function validateReferences(
	cameras: Entry[],
	layouts: (Entry & { tiles: (Entry & { cameraId: string })[] })[],
	selected: string | null,
) {
	const known = ids(cameras);
	const available = ids(layouts);
	if (selected !== null && !available.has(selected)) throw new Error(t("Layout selecionado não existe."));
	for (const layout of layouts) {
		ids(layout.tiles);
		if (layout.tiles.some((tile) => !known.has(tile.cameraId)))
			throw new Error(t("Layout faz referência a uma câmera inexistente."));
	}
}
