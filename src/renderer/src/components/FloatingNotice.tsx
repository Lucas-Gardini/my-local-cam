import { t } from "@shared/i18n";
import { formatShortcut } from "@shared/shortcut";
import { useState } from "react";
import { useFloating } from "../stores/floatingStore";

/** Without it, a shortcut lost to another program would just stop working with no explanation. */
export function FloatingNotice({ onOpenSettings }: { onOpenSettings: () => void }) {
	const floating = useFloating();
	const [dismissed, setDismissed] = useState(false);
	if (!floating || dismissed || !floating.unavailable.length) return null;
	const shortcuts = floating.unavailable.map((name) => formatShortcut(floating[name]));
	return (
		<div
			role="status"
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span>
				{t("Câmera flutuante:")} {shortcuts.join(" e ")} {t("já em uso por outro programa. Escolha outro atalho.")}
			</span>
			<span className="flex gap-2">
				<button type="button" className="settings-primary" onClick={onOpenSettings}>
					{t("Abrir Ajustes")}
				</button>
				<button type="button" className="settings-secondary" onClick={() => setDismissed(true)}>
					{t("Agora não")}
				</button>
			</span>
		</div>
	);
}
