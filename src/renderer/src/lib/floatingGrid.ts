/** How many columns show the largest 16:9 pictures. */
export function floatingColumns(count: number, width: number, height: number): number {
	const pictureWidth = (columns: number) =>
		Math.min(width / columns, (height / Math.ceil(count / columns)) * (16 / 9));
	let best = 1;
	for (let columns = 2; columns <= count; columns++) if (pictureWidth(columns) > pictureWidth(best)) best = columns;
	return best;
}
