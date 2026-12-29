import { t } from "@shared/i18n";
import { LayoutGrid, Plus, Radar } from "lucide-react";
import { useState } from "react";

interface EmptyLayoutProps {
	/** Cameras that could be on this layout. */
	cameraCount: number;
	onSearch: () => void;
	onAddManually: () => void;
	onAddAll: () => Promise<void>;
}

/** The way out of an empty screen, for who has just installed the app or created a layout. */
export function EmptyLayout({ cameraCount, onSearch, onAddManually, onAddAll }: EmptyLayoutProps) {
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const some = cameraCount > 0;
	return (
		<div className="flex h-full flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-zinc-800 px-6 text-center">
			<div>
				<p className="text-sm font-medium text-zinc-100">
					{some ? t("Nenhuma câmera neste layout ainda.") : t("Nenhuma câmera cadastrada ainda.")}
				</p>
				<p className="mt-1 text-xs text-zinc-400">
					{some
						? t("Coloque todas de uma vez ou escolha em Editar layout.")
						: t("Procure as câmeras da sua rede ou digite o endereço.")}
				</p>
			</div>
			<div className="flex flex-wrap justify-center gap-2">
				{some ? (
					<button
						type="button"
						disabled={busy}
						onClick={() => {
							setBusy(true);
							setFailed(false);
							void onAddAll()
								.catch(() => setFailed(true))
								.finally(() => setBusy(false));
						}}
						className="settings-primary flex items-center gap-1.5"
					>
						<LayoutGrid className="h-3.5 w-3.5" />
						{t("Adicionar todas")}
					</button>
				) : (
					<>
						<button type="button" onClick={onSearch} className="settings-primary flex items-center gap-1.5">
							<Radar className="h-3.5 w-3.5" />
							{t("Buscar câmeras")}
						</button>
						<button
							type="button"
							onClick={onAddManually}
							className="settings-secondary flex items-center gap-1.5"
						>
							<Plus className="h-3.5 w-3.5" />
							{t("Adicionar manualmente")}
						</button>
					</>
				)}
			</div>
			{failed && (
				<p role="alert" className="text-xs text-red-400">
					{t("Não foi possível salvar o layout. Tente novamente.")}
				</p>
			)}
		</div>
	);
}
