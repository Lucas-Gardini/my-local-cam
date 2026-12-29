import { t } from "@shared/i18n";
import { useState } from "react";

const KEY = "weak-storage-seen";

/** Linux without a password vault: the app works, but the user must know what that means. */
export function StorageNotice() {
	const [seen, setSeen] = useState(() => localStorage.getItem(KEY) === "1");
	if (seen) return null;
	return (
		<div
			role="status"
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span>
				{t("Este sistema não tem um cofre de senhas ativo. As senhas das câmeras ficam salvas com proteção fraca neste computador.")}
			</span>
			<button
				type="button"
				className="settings-secondary"
				onClick={() => {
					localStorage.setItem(KEY, "1");
					setSeen(true);
				}}
			>
				{t("Entendi")}
			</button>
		</div>
	);
}
