import type { CameraLayout } from "@shared/layout.types";

interface LayoutSelectorProps {
	layouts: CameraLayout[];
	selectedId: string | null;
	onSelect: (id: string) => void;
}

export function LayoutSelector({ layouts, selectedId, onSelect }: LayoutSelectorProps) {
	return (
		<select
			className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-500"
			value={selectedId ?? ""}
			onChange={(event) => onSelect(event.target.value)}
		>
			{layouts.map((layout) => (
				<option key={layout.id} value={layout.id}>
					{layout.name}
				</option>
			))}
		</select>
	);
}
