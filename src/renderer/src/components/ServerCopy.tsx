import { t } from "@shared/i18n";
import type { ServerState } from "@shared/server.types";
import { useState } from "react";

/** A new server starts empty, and what is needed may be all in this computer. */
export function ServerCopy({ server }: { server: ServerState | null }) {
	const [dismissed, setDismissed] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	if (!server?.canCopy || dismissed) return null;
	const { localCameras: count } = server;

	async function copy() {
		setBusy(true);
		setError("");
		const result = await window.myLocalCam.server
			.copy()
			.catch(() => ({ ok: false as const, message: t("Não foi possível copiar. Tente novamente.") }));
		if (!result.ok) setError(result.message);
		setBusy(false);
	}
	return (
		<div
			role="status"
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span>
				{error ||
					t("O servidor ainda não tem câmeras. Copiar para ele o cadastro e os layouts deste computador? Webcams USB ficam só aqui.")}
			</span>
			<span className="flex gap-2">
				<button type="button" className="settings-primary" disabled={busy} onClick={() => void copy()}>
					{busy ? t("Copiando…") : count === 1 ? t("Copiar 1 câmera") : t("Copiar {0} câmeras", count)}
				</button>
				<button type="button" className="settings-secondary" onClick={() => setDismissed(true)}>
					{t("Agora não")}
				</button>
			</span>
		</div>
	);
}
