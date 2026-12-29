import { t } from "@shared/i18n";
import { useState } from "react";
import {
	ArrowDown,
	ArrowUp,
	Columns3,
	Copy,
	LayoutGrid as GridIcon,
	PanelLeft,
	Plus,
	Trash2,
	X,
} from "lucide-react";
import type { CameraFitMode, CameraViewModel } from "@shared/camera.types";
import type { CameraLayoutTile } from "@shared/layout.types";
import type { CameraQuality } from "@shared/settings.types";
import { LayoutGrid } from "../components/LayoutGrid";
import {
	addToLayout,
	applyLayoutPreset,
	detectLayoutPreset,
	type LayoutPreset,
	sortTilesByReadingOrder,
	swapTilePositions,
} from "../lib/layoutPresets";
import type { CameraSignal } from "../lib/cameraSignal";
import type { PlayerState } from "../lib/player";
import type { OfferUndo } from "../components/UndoNotice";
import type { useLayouts } from "../stores/layoutStore";

interface LayoutEditorPageProps {
	layoutsState: ReturnType<typeof useLayouts>;
	cameras: CameraViewModel[];
	signals: Record<string, CameraSignal>;
	onRemoved: OfferUndo;
	baseUrl: string;
	defaultQuality: CameraQuality;
	onFitModeChange: (cameraId: string, fitMode: CameraFitMode) => Promise<void>;
	onActivate: (cameraId: string) => Promise<void>;
	onStatusChange?: (cameraId: string, state: PlayerState | null) => void;
	onDone: () => void;
}

const presetMeta: Array<{
	id: LayoutPreset;
	label: string;
	description: string;
	Icon: typeof PanelLeft;
}> = [
	{
		id: "focus",
		label: t("Foco"),
		description: t("Uma câmera em destaque e as outras ao lado."),
		Icon: PanelLeft,
	},
	{
		id: "grid",
		label: t("Grade"),
		description: t("Todas as câmeras distribuídas em grade equilibrada."),
		Icon: GridIcon,
	},
	{
		id: "strip",
		label: t("Tira"),
		description: t("Todas as câmeras lado a lado em faixas verticais."),
		Icon: Columns3,
	},
];

/** Saves on `Enter` or when the field loses focus. An empty name goes back to the saved one. */
function LayoutName({ name, onRename }: { name: string; onRename: (name: string) => void }) {
	const [draft, setDraft] = useState<string | null>(null);

	function commit() {
		const next = draft?.trim();
		setDraft(null);
		if (next && next !== name) onRename(next);
	}

	return (
		<input
			id="layout-name"
			value={draft ?? name}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={commit}
			onKeyDown={(event) => {
				if (event.key === "Enter") commit();
			}}
			className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-500 focus:outline-none"
		/>
	);
}

export function LayoutEditorPage({
	layoutsState,
	cameras,
	signals,
	onRemoved,
	baseUrl,
	defaultQuality,
	onFitModeChange,
	onActivate,
	onStatusChange,
	onDone,
}: LayoutEditorPageProps) {
	const { layouts, selected, saveLayout, duplicateLayout, removeLayout } = layoutsState;
	const [addCameraId, setAddCameraId] = useState("");

	if (!selected) {
		return (
			<div className="flex h-full items-center justify-center text-sm text-zinc-400">
				{t("Nenhum layout selecionado.")}
			</div>
		);
	}

	const activePreset = detectLayoutPreset(selected.tiles, selected.columns);
	const orderedTiles = sortTilesByReadingOrder(selected.tiles);
	const availableCameras = cameras.filter(
		(camera) => !selected.tiles.some((tile) => tile.cameraId === camera.id),
	);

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
		const clamped = Math.max(1, Math.min(24, columns || 1));
		void saveLayout({ ...selected, columns: clamped });
	}

	function handleApplyPreset(preset: LayoutPreset) {
		if (!selected) return;
		const next = applyLayoutPreset(selected.tiles, preset);
		void saveLayout({ ...selected, columns: next.columns, tiles: next.tiles });
	}

	function handleAddCamera() {
		if (!selected || !addCameraId) return;
		void saveLayout(addToLayout(selected, [addCameraId]));
		setAddCameraId("");
	}

	function handleRemoveTile(tileId: string) {
		if (!selected) return;
		const nextTiles = selected.tiles.filter((tile) => tile.id !== tileId);
		if (activePreset && nextTiles.length > 0) {
			const arranged = applyLayoutPreset(nextTiles, activePreset);
			void saveLayout({ ...selected, columns: arranged.columns, tiles: arranged.tiles });
		} else {
			void saveLayout({ ...selected, tiles: nextTiles });
		}
	}

	function handleMove(index: number, delta: -1 | 1) {
		if (!selected) return;
		const target = index + delta;
		const next = swapTilePositions(selected.tiles, index, target);
		void saveLayout({ ...selected, tiles: next });
	}

	const activeMeta = presetMeta.find((item) => item.id === activePreset);

	return (
		<div className="flex h-full min-h-0">
			<div className="min-w-0 flex-1 overflow-auto p-1.5">
				<LayoutGrid
					layout={selected}
					cameras={cameras}
					baseUrl={baseUrl}
					editable
					defaultQuality={defaultQuality}
					onExpand={() => {}}
					onFitModeChange={onFitModeChange}
					onActivate={onActivate}
					onTilesChange={handleTilesChange}
					onStatusChange={onStatusChange}
				/>
			</div>

			<aside className="flex w-80 shrink-0 flex-col border-l border-zinc-800/90 bg-zinc-950">
				<div className="flex items-start justify-between border-b border-zinc-800/90 px-5 py-4">
					<div>
						<div className="eyebrow">{t("Composição")}</div>
						<h2 className="mt-0.5 text-base font-semibold text-zinc-100">{t("Editar layout")}</h2>
					</div>
					<button
						type="button"
						onClick={onDone}
						title={t("Fechar editor (Esc)")}
						aria-label={t("Voltar para as câmeras")}
						className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
					>
						<X className="h-4 w-4" />
					</button>
				</div>

				<div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
					<div>
						<label htmlFor="layout-name" className="mb-1.5 block text-xs font-medium text-zinc-300">
							{t("Nome do layout")}
						</label>
						<LayoutName key={selected.id} name={selected.name} onRename={handleRename} />
					</div>

					<div>
						<div className="mb-2 text-xs font-medium text-zinc-300">{t("Composição")}</div>
						<div className="grid grid-cols-3 gap-2">
							{presetMeta.map(({ id, label, Icon }) => {
								const active = activePreset === id;
								return (
									<button
										key={id}
										type="button"
										aria-pressed={active}
										onClick={() => handleApplyPreset(id)}
										className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-medium transition-colors ${
											active
												? "border-white bg-white text-zinc-950"
												: "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"
										}`}
									>
										<Icon className="h-4 w-4" strokeWidth={active ? 2.2 : 1.7} />
										{label}
									</button>
								);
							})}
						</div>
						<p className="mt-2 text-xs leading-relaxed text-zinc-400">
							{activeMeta
								? activeMeta.description
								: t("Disposição livre. Arraste ou redimensione as câmeras diretamente na grade.")}
						</p>
					</div>

					<p className="text-xs leading-relaxed text-zinc-400">
						{t("Pelo teclado: Tab chega a cada câmera da grade, as setas movem e Shift com setas redimensiona.")}
					</p>

					<div>
						<div className="mb-2 flex items-center justify-between">
							<span className="text-xs font-medium text-zinc-300">{t("Câmeras no layout")}</span>
							<span className="font-mono text-xs tabular-nums text-zinc-400">
								{selected.tiles.length}/{cameras.length}
							</span>
						</div>
						{activePreset === "focus" && orderedTiles.length > 0 && (
							<p className="mb-2.5 text-xs text-zinc-400">
								{t("No modo Foco, a primeira câmera ocupa o destaque.")}
							</p>
						)}

						<ul className="flex flex-col gap-1.5">
							{orderedTiles.map((tile, index) => {
								const camera = cameras.find((c) => c.id === tile.cameraId);
								const name = camera?.name ?? t("Câmera removida");
								const online = signals[tile.cameraId] === "online";
								return (
									<li
										key={tile.id}
										className="flex items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-2.5 py-2"
									>
										<span className="font-mono text-xs tabular-nums text-zinc-400">
											{String(index + 1).padStart(2, "0")}
										</span>
										<span
											className={`h-1.5 w-1.5 shrink-0 rounded-full ${
												online ? "bg-zinc-100" : "border border-zinc-500"
											}`}
										/>
										<span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-100">
											{name}
										</span>
										<div className="flex items-center gap-0.5">
											<button
												type="button"
												disabled={index === 0}
												onClick={() => handleMove(index, -1)}
												title={t("Mover para cima")}
												aria-label={t("Mover {0} para cima", name)}
												className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-25"
											>
												<ArrowUp className="h-3 w-3" />
											</button>
											<button
												type="button"
												disabled={index === orderedTiles.length - 1}
												onClick={() => handleMove(index, 1)}
												title={t("Mover para baixo")}
												aria-label={t("Mover {0} para baixo", name)}
												className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-25"
											>
												<ArrowDown className="h-3 w-3" />
											</button>
											<button
												type="button"
												onClick={() => handleRemoveTile(tile.id)}
												title={t("Remover do layout")}
												aria-label={t("Remover {0} do layout", name)}
												className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-red-400"
											>
												<X className="h-3 w-3" />
											</button>
										</div>
									</li>
								);
							})}
						</ul>

						{availableCameras.length > 0 && (
							<div className="mt-3 flex items-center gap-2">
								<select
									aria-label={t("Câmera para adicionar")}
									value={addCameraId}
									onChange={(event) => setAddCameraId(event.target.value)}
									className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-2.5 py-2 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
								>
									<option value="">{t("Adicionar câmera…")}</option>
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
									title={t("Adicionar câmera ao layout")}
									className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-35"
								>
									<Plus className="h-4 w-4" />
								</button>
							</div>
						)}
					</div>

					<details className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 px-3 py-2.5 text-xs text-zinc-400">
						<summary className="cursor-pointer select-none font-medium text-zinc-300">
							{t("Ajuste avançado da grade")}
						</summary>
						<label className="mt-3 flex items-center justify-between gap-2">
							<span>{t("Colunas")}</span>
							<input
								type="number"
								min={1}
								max={24}
								value={selected.columns}
								onChange={(event) => handleColumnsChange(Number(event.target.value))}
								className="w-16 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-right font-mono text-xs text-zinc-100"
							/>
						</label>
					</details>
				</div>

				<div className="flex items-center gap-2 border-t border-zinc-800/90 px-5 py-3.5">
					<button
						type="button"
						onClick={() => void duplicateLayout(selected.id)}
						className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-900"
					>
						<Copy className="h-3.5 w-3.5" />
						{t("Duplicar")}
					</button>
					<button
						type="button"
						onClick={() => {
							if (layouts.length <= 1) return;
							const { id, name } = selected;
							void removeLayout(id).then(() => onRemoved({ kind: "layout", id, name }));
						}}
						disabled={layouts.length <= 1}
						className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:border-red-900 hover:bg-red-950/30 hover:text-red-400 disabled:opacity-35"
					>
						<Trash2 className="h-3.5 w-3.5" />
						{t("Excluir")}
					</button>
				</div>
			</aside>
		</div>
	);
}
