declare module "react-grid-layout/build/utils" {
	import type { Layout } from "react-grid-layout";
	type CompactType = "vertical" | "horizontal" | null;
	export function compact(layout: Layout[], type: CompactType, columns: number): Layout[];
	/** Changes the items it receives. */
	export function moveElement(
		layout: Layout[],
		item: Layout,
		x: number | undefined,
		y: number | undefined,
		isUserAction: boolean,
		preventCollision: boolean,
		type: CompactType,
		columns: number,
	): Layout[];
}
