import { useState } from "react";
import { useAutoBackup } from "../stores/autoBackupStore";

/** Copies that stopped in silence would only be noticed on the day they are needed. */
export function BackupNotice({ onOpenSettings }: { onOpenSettings: () => void }) {
	const problem = useAutoBackup()?.problem ?? null;
	const [dismissed, setDismissed] = useState<string | null>(null);
	if (!problem || problem === dismissed) return null;
	return (
		<div
			role="status"
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span>Backup automático: {problem}</span>
			<span className="flex gap-2">
				<button type="button" className="settings-primary" onClick={onOpenSettings}>
					Abrir Ajustes
				</button>
				<button type="button" className="settings-secondary" onClick={() => setDismissed(problem)}>
					Agora não
				</button>
			</span>
		</div>
	);
}
