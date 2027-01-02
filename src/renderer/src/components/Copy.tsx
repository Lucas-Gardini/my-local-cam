import { t } from "@shared/i18n";
import { useState } from "react";

export function Copy({ text, label, onError }: { text: string; label: string; onError: (text: string) => void }) {
	const [copied, setCopied] = useState("");
	return (
		<span className="flex items-center gap-3">
			<button
				type="button"
				className="settings-secondary shrink-0"
				onClick={() =>
					void navigator.clipboard.writeText(text).then(
						() => setCopied(text),
						() => onError(t("Não foi possível copiar.")),
					)
				}
			>
				{label}
			</button>
			<span role="status" className="text-xs text-zinc-400">
				{copied === text && t("Copiado")}
			</span>
		</span>
	);
}

/** To be typed in another machine. */
export function Command({ text, onError }: { text: string; onError: (text: string) => void }) {
	return (
		<>
			<pre className="select-text whitespace-pre-wrap break-all text-left font-mono text-xs text-zinc-300">{text}</pre>
			<Copy text={text} label={t("Copiar comando")} onError={onError} />
		</>
	);
}
