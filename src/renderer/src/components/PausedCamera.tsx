import { t } from "@shared/i18n";
import { Pause, Play } from "lucide-react";
import { useState } from "react";

/** In the place of the video. Nothing connects to the camera until someone brings it back. */
export function PausedCamera({ name, onActivate }: { name: string; onActivate: () => Promise<void> }) {
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	return (
		<section
			aria-label={t("{0}, pausada", name)}
			className="flex h-full w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-md border border-dashed border-zinc-800 p-3 text-center"
		>
			<Pause className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden />
			<p className="max-w-full truncate text-sm font-medium text-zinc-300">{name}</p>
			<p role={failed ? "alert" : undefined} className="text-xs text-zinc-400">
				{failed ? t("Não foi possível ativar. Tente de novo.") : t("Pausada")}
			</p>
			<button
				type="button"
				disabled={busy}
				onClick={() => {
					setBusy(true);
					setFailed(false);
					void onActivate()
						.catch(() => setFailed(true))
						.finally(() => setBusy(false));
				}}
				className="settings-secondary flex shrink-0 items-center gap-1.5"
			>
				<Play className="h-3.5 w-3.5" />
				{t("Ativar")}
			</button>
		</section>
	);
}
