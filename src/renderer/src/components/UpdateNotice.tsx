import { useState } from "react";
import { useUpdates } from "../stores/updateStore";

export function UpdateNotice() {
	const [updates] = useUpdates();
	const [hidden, setHidden] = useState<string | null>(null);
	if (!updates?.latest || updates.dismissed || hidden === updates.latest) return null;
	return (
		<div
			role="status"
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span>
				MyLocalCam {updates.latest} disponível. Você usa a {updates.version}.
			</span>
			<span className="flex gap-2">
				<button
					type="button"
					className="settings-primary"
					onClick={() => void window.myLocalCam.updates.open().catch(() => {})}
				>
					Ver no GitHub
				</button>
				<button
					type="button"
					className="settings-secondary"
					onClick={() => {
						setHidden(updates.latest);
						void window.myLocalCam.updates.dismiss().catch(() => {});
					}}
				>
					Agora não
				</button>
			</span>
		</div>
	);
}
