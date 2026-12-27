import { useState } from "react";
import { type AppPreferences, UPDATE_REFUSED, type UpdatePreferencesInput } from "@shared/settings.types";
import { useUpdates } from "../stores/updateStore";
import { Toggle } from "./Toggle";

export function UpdateSettings({
	preferences,
	update,
}: {
	preferences: AppPreferences;
	update: (input: UpdatePreferencesInput) => Promise<void>;
}) {
	const [updates, setUpdates] = useUpdates();
	const [checking, setChecking] = useState(false);
	const [message, setMessage] = useState("");

	async function check() {
		setChecking(true);
		setMessage("");
		try {
			const state = await window.myLocalCam.updates.check();
			setUpdates(state);
			if (!state.latest) setMessage("Você já usa a última versão.");
		} catch (error) {
			// Electron adds its own text around the message.
			setMessage(
				String(error).includes(UPDATE_REFUSED)
					? UPDATE_REFUSED
					: "Não foi possível consultar o GitHub. Verifique a internet e tente de novo.",
			);
		} finally {
			setChecking(false);
		}
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">Atualização</h2>
				<p className="mt-1 text-xs leading-relaxed text-zinc-500">
					A consulta vai ao GitHub e não envia nada sobre você ou as câmeras. Nada é baixado sozinho.
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">Versão {updates?.version ?? "…"}</div>
						<p role="status" className="mt-0.5 text-xs text-zinc-500">
							{updates?.latest ? `A ${updates.latest} está disponível.` : message || "Versão instalada."}
						</p>
						{updates?.latest && message && <p className="mt-0.5 text-xs text-zinc-500">{message}</p>}
					</div>
					{updates?.latest ? (
						<button
							type="button"
							className="settings-primary shrink-0"
							onClick={() =>
								void window.myLocalCam.updates
									.open()
									.catch(() => setMessage("Não foi possível abrir o navegador."))
							}
						>
							Ver no GitHub
						</button>
					) : (
						<button
							type="button"
							className="settings-secondary shrink-0"
							disabled={checking}
							onClick={() => void check()}
						>
							{checking ? "Procurando…" : "Procurar atualização"}
						</button>
					)}
				</div>
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">Avisar de versão nova</div>
						<p className="mt-0.5 text-xs text-zinc-500">Consulta ao abrir o app e uma vez por dia.</p>
					</div>
					<Toggle
						checked={preferences.updateCheck}
						label="Avisar de versão nova"
						onChange={(updateCheck) => void update({ updateCheck })}
					/>
				</div>
			</div>
		</section>
	);
}
