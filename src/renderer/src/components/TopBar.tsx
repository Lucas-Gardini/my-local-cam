import { useEffect, useState } from "react";
import { Camera, Copy, Maximize, Minus, Pencil, Settings as SettingsIcon, Square, X } from "lucide-react";
import type { CameraLayout } from "@shared/layout.types";
import { LayoutSelector } from "./LayoutSelector";

interface TopBarProps {
	tools?: React.ReactNode;
	auxiliary?: boolean;
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	onSelectLayout: (id: string) => void;
	editing: boolean;
	onToggleEditing: () => void;
	onOpenCameras: () => void;
	onOpenSettings: () => void;
	onToggleFullscreen: () => void;
}

export function WindowControls() {
	const [maximized, setMaximized] = useState(false);

	useEffect(() => {
		void window.myLocalCam.window.isMaximized().then(setMaximized);
		return window.myLocalCam.window.onMaximizedChange(setMaximized);
	}, []);

	return (
		<div className="no-drag flex items-center">
			<button
				type="button"
				onClick={() => void window.myLocalCam.window.minimize()}
				title="Minimizar"
				className="rounded-md p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
			>
				<Minus className="h-3.5 w-3.5" />
			</button>
			<button
				type="button"
				onClick={() => void window.myLocalCam.window.toggleMaximize()}
				title={maximized ? "Restaurar" : "Maximizar"}
				className="rounded-md p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
			>
				{maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
			</button>
			<button
				type="button"
				onClick={() => void window.myLocalCam.window.close()}
				title="Fechar"
				className="rounded-md p-2 text-zinc-400 transition-colors hover:bg-red-600 hover:text-white"
			>
				<X className="h-3.5 w-3.5" />
			</button>
		</div>
	);
}

export function TopBar({
	tools,
	auxiliary,
	layouts,
	selectedLayoutId,
	onSelectLayout,
	editing,
	onToggleEditing,
	onOpenCameras,
	onOpenSettings,
	onToggleFullscreen,
}: TopBarProps) {
	return (
		<header
			className="drag-region flex h-11 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950 pl-3"
			onDoubleClick={() => void window.myLocalCam.window.toggleMaximize()}
		>
			<div className="no-drag flex items-center gap-3">
				<span className="text-sm font-semibold tracking-tight text-zinc-100">MyLocalCam</span>
				<LayoutSelector layouts={layouts} selectedId={selectedLayoutId} onSelect={onSelectLayout} />
			</div>

			<div className="no-drag flex items-center gap-1.5 pr-1.5">
				{tools}
				{!auxiliary && (
					<>
						<button
							type="button"
							onClick={onToggleEditing}
							title="Editar layout"
							className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors ${
								editing ? "bg-zinc-100 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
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
							onClick={onOpenSettings}
							title="Configurações"
							className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
						>
							<SettingsIcon className="h-3.5 w-3.5" />
							Config
						</button>
					</>
				)}
				<button
					type="button"
					onClick={onToggleFullscreen}
					title="Tela cheia (F11)"
					className="rounded-md p-1.5 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
				>
					<Maximize className="h-3.5 w-3.5" />
				</button>

				<div className="mx-1 h-5 w-px bg-zinc-800" />

				<WindowControls />
			</div>
		</header>
	);
}
