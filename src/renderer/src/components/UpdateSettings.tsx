import { t } from "@shared/i18n";
import { useState } from "react";
import { type AppPreferences, UPDATE_REFUSED, type UpdatePreferencesInput } from "@shared/settings.types";
import { useUpdates } from "../stores/updateStore";
import { Toggle } from "./Toggle";
import { installNote, UpdateActions } from "./UpdateActions";
import { Scope } from "./Scope";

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
			if (!state.latest) setMessage(t("Você já usa a última versão."));
		} catch (error) {
			// Electron adds its own text around the message.
			setMessage(
				String(error).includes(t(UPDATE_REFUSED))
					? t(UPDATE_REFUSED)
					: t("Não foi possível consultar o GitHub. Verifique a internet e tente de novo."),
			);
		} finally {
			setChecking(false);
		}
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Atualização")}</h2>
				<Scope />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("A consulta vai ao GitHub e não envia nada sobre você ou as câmeras. Baixar e instalar só acontecem quando você clica.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">{t("Versão")} {updates?.version ?? "…"}</div>
						<p role="status" className="mt-0.5 text-xs text-zinc-400">
							{updates?.latest ? t("A {0} está disponível.", updates.latest) : message || t("Versão instalada.")}
						</p>
						{updates?.latest && installNote(updates) && (
							<p className="mt-0.5 text-xs text-zinc-400">{installNote(updates)}</p>
						)}
					</div>
					{updates?.latest ? (
						<div className="flex shrink-0 gap-2 text-xs">
							<UpdateActions updates={updates} />
						</div>
					) : (
						<button
							type="button"
							className="settings-secondary shrink-0"
							disabled={checking}
							onClick={() => void check()}
						>
							{checking ? t("Procurando…") : t("Procurar atualização")}
						</button>
					)}
				</div>
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">{t("Avisar de versão nova")}</div>
						<p className="mt-0.5 text-xs text-zinc-400">{t("Consulta ao abrir o app e uma vez por dia.")}</p>
					</div>
					<Toggle
						checked={preferences.updateCheck}
						label={t("Avisar de versão nova")}
						onChange={(updateCheck) => void update({ updateCheck })}
					/>
				</div>
			</div>
		</section>
	);
}
