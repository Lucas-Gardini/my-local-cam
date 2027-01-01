import { t } from "@shared/i18n";
import { describeWarning } from "@shared/recordingWarnings";
import { useState } from "react";
import { useRecordingSummary } from "../stores/serverStore";

/** What stopped recording in the server would only be noticed on the day it is needed. */
export function RecordingNotice({ connected, onOpenSettings }: { connected: boolean; onOpenSettings: () => void }) {
	const texts = useRecordingSummary(connected)?.warnings.map(describeWarning) ?? [];
	const [dismissed, setDismissed] = useState<string[]>([]);
	const news = texts.filter((text) => !dismissed.includes(text));
	if (!news.length) return null;
	return (
		<div
			role="status"
			aria-label={t("Avisos da gravação")}
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span className="min-w-0 flex-1">
				{news[0]}
				{news.length > 1 && ` ${news.length === 2 ? t("E mais 1 aviso.") : t("E mais {0} avisos.", news.length - 1)}`}
			</span>
			<span className="flex gap-2">
				<button type="button" className="settings-primary" onClick={onOpenSettings}>
					{t("Abrir Ajustes")}
				</button>
				<button type="button" className="settings-secondary" onClick={() => setDismissed(texts)}>
					{t("Agora não")}
				</button>
			</span>
		</div>
	);
}
