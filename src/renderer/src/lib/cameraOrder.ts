/** Fewer cameras than this fit on the screen without a search. */
export const SEARCH_FROM = 9;

export function moveItem<T>(items: T[], from: number, to: number): T[] {
	if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
	const rest = items.filter((_, index) => index !== from);
	return [...rest.slice(0, to), items[from], ...rest.slice(to)];
}

const plain = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase();

export function matchesSearch(name: string, search: string): boolean {
	const target = plain(name);
	return plain(search)
		.split(/\s+/)
		.every((word) => target.includes(word));
}
