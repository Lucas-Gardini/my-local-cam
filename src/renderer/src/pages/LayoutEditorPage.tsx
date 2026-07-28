import { useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { LayoutGrid } from "../components/LayoutGrid";
import type { useLayouts } from "../stores/layoutStore";

interface LayoutEditorPageProps {
	layoutsState: ReturnType<typeof useLayouts>;
	cameras: CameraViewModel[];
	baseUrl: string;
	defaultQuality: CameraQuality;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
}

export function LayoutEditorPage({
	layoutsState,
	cameras,
	baseUrl,
	defaultQuality,
	onFitModeChange,
}: LayoutEditorPageProps) {
	const { layouts, selected, saveLayout, createLayout, duplicateLayout, removeLayout, selectLayout } =
		layoutsState;
	const [newLayoutName, setNewLayoutName] = useState("");
	const [addCameraId, setAddCameraId] = useState("");

	if (!selected) {
		return <p className="text-sm text-zinc-500">Nenhum layout selecionado.</p>;
	}

	function handleTilesChange(tiles: CameraLayoutTile[]) {
		if (!selected) return;
		void saveLayout({ ...selected, tiles });
	}

	function handleRename(name: string) {
		if (!selected) return;
		void saveLayout({ ...selected, name });
	}

	function handleColumnsChange(columns: number) {
		if (!selected) return;
		void saveLayout({ ...selected, columns });
	}

	function handleAddCamera() {
		if (!selected || !addCameraId) return;
		const maxY = selected.tiles.reduce((max, tile) => Math.max(max, tile.y + tile.height), 0);
		const tile: CameraLayoutTile = {
			id: crypto.randomUUID(),
			cameraId: addCameraId,
			x: 0,
			y: maxY,
			width: 6,
			height: 4,
		};
		void saveLayout({ ...selected, tiles: [...selected.tiles, tile] });
		setAddCameraId("");
	}

	function handleRemoveTile(tileId: string) {
		if (!selected) return;
		void saveLayout({ ...selected, tiles: selected.tiles.filter((tile) => tile.id !== tileId) });
	}

	const availableCameras = cameras.filter(
		(camera) => !selected.tiles.some((tile) => tile.cameraId === camera.id),
	);

	return (
		<div className="flex h-full flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<input
					value={selected.name}
					onChange={(event) => handleRename(event.target.value)}
					className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm text-zinc-100"
				/>

				<label className="flex items-center gap-1.5 text-xs text-zinc-400">
					Colunas
					<input
						type="number"
						min={1}
						max={24}
						value={selected.columns}
						onChange={(event) => handleColumnsChange(Number(event.target.value) || 1)}
						className="w-16 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm text-zinc-100"
					/>
				</label>

				<select
					value={addCameraId}
					onChange={(event) => setAddCameraId(event.target.value)}
					className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm text-zinc-100"
				>
					<option value="">Adicionar câmera…</option>
					{availableCameras.map((camera) => (
						<option key={camera.id} value={camera.id}>
							{camera.name}
						</option>
					))}
				</select>
				<button
					type="button"
					onClick={handleAddCamera}
					disabled={!addCameraId}
					className="flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-900 disabled:opacity-40"
				>
					<Plus className="h-3.5 w-3.5" />
					Adicionar
				</button>

				<button
					type="button"
					onClick={() => void duplicateLayout(selected.id)}
					className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
				>
					<Copy className="h-3.5 w-3.5" />
					Duplicar
				</button>

				<button
					type="button"
					onClick={() => {
						if (layouts.length <= 1) return;
						void removeLayout(selected.id);
					}}
					disabled={layouts.length <= 1}
					className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-red-400 hover:bg-zinc-800 disabled:opacity-40"
				>
					<Trash2 className="h-3.5 w-3.5" />
					Excluir
				</button>

				<div className="ml-auto flex items-center gap-2">
					<input
						value={newLayoutName}
						onChange={(event) => setNewLayoutName(event.target.value)}
						placeholder="Nome do novo layout"
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm text-zinc-100"
					/>
					<button
						type="button"
						onClick={() => {
							const name = newLayoutName.trim();
							if (!name) return;
							void createLayout(name).then((layout) => selectLayout(layout.id));
							setNewLayoutName("");
						}}
						className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
					>
						<Plus className="h-3.5 w-3.5" />
						Criar layout
					</button>
				</div>
			</div>

			<div className="flex-1 overflow-auto">
				<LayoutGrid
					layout={selected}
					cameras={cameras}
					baseUrl={baseUrl}
					editable
					defaultQuality={defaultQuality}
					onExpand={() => {}}
					onFitModeChange={onFitModeChange}
					onTilesChange={handleTilesChange}
				/>
			</div>

			{selected.tiles.length > 0 && (
				<div className="flex flex-wrap gap-2 border-t border-zinc-800 pt-2">
					{selected.tiles.map((tile) => {
						const camera: CameraViewModel | undefined = cameras.find((c) => c.id === tile.cameraId);
						return (
							<button
								key={tile.id}
								type="button"
								onClick={() => handleRemoveTile(tile.id)}
								className="flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-300 hover:border-red-500 hover:text-red-400"
								title="Remover do layout"
							>
								{camera?.name ?? tile.cameraId}
								<Trash2 className="h-3 w-3" />
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
}
