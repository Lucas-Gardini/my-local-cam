import { Camera, Maximize, Pencil } from "lucide-react";
import type { CameraLayout } from "@shared/layout.types";
import { LayoutSelector } from "./LayoutSelector";

interface TopBarProps {
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	onSelectLayout: (id: string) => void;
	editing: boolean;
	onToggleEditing: () => void;
	onOpenCameras: () => void;
	onToggleFullscreen: () => void;
}

export function TopBar({
	layouts,
	selectedLayoutId,
	onSelectLayout,
	editing,
	onToggleEditing,
	onOpenCameras,
	onToggleFullscreen,
}: TopBarProps) {
	return (
		<header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950 px-3">
			<div className="flex items-center gap-3">
				<span className="text-sm font-semibold tracking-tight text-zinc-100">MyLocalCam</span>
				<LayoutSelector layouts={layouts} selectedId={selectedLayoutId} onSelect={onSelectLayout} />
			</div>

			<div className="flex items-center gap-1.5">
				<button
					type="button"
					onClick={onToggleEditing}
					title="Editar layout"
					className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors ${
						editing
							? "bg-zinc-100 text-zinc-900"
							: "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
					}`}
				>
					<Pencil className="h-3.5 w-3.5" />
					Editar
				</button>

				<button
					type="button"
					onClick={onOpenCameras}
					title="Câmeras"
					className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
				>
					<Camera className="h-3.5 w-3.5" />
					Câmeras
				</button>

				<button
					type="button"
					onClick={onToggleFullscreen}
					title="Tela cheia (F11)"
					className="rounded-md p-1.5 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
				>
					<Maximize className="h-3.5 w-3.5" />
				</button>
			</div>
		</header>
	);
}
