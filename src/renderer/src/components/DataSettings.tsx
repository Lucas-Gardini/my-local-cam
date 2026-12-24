import { useState } from "react";
import type { AppPreferences, UpdatePreferencesInput } from "@shared/settings.types";

export function DataSettings({
	preferences: p,
	update,
}: {
	preferences: AppPreferences;
	update: (input: UpdatePreferencesInput) => Promise<void>;
}) {
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");
	async function backup(action: "import" | "export") {
		setBusy(true);
		setMessage("");
		try {
			const result = await window.myLocalCam.settings[action](password);
			setMessage(
				result.message ??
					(result.ok
						? action === "import"
							? "Dados restaurados."
							: "Backup salvo."
						: "Operação cancelada."),
			);
		} catch {
			setMessage("Não foi possível concluir a operação.");
		} finally {
			setBusy(false);
			setPassword("");
		}
	}
	return (
		<>
			<section className="grid gap-3 rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-sm">
				<label className="flex justify-between">
					Tema claro
					<input
						type="checkbox"
						checked={p.theme === "light"}
						onChange={(e) => void update({ theme: e.target.checked ? "light" : "dark" })}
					/>
				</label>
				<label className="flex justify-between">
					Qualidade adaptativa · SD na grade e HD ao ampliar
					<input
						type="checkbox"
						checked={!!p.adaptive}
						onChange={(e) => void update({ adaptive: e.target.checked })}
					/>
				</label>
				<label className="flex justify-between">
					Bloqueio por inatividade {p.hasUnlockPassword ? "" : "· defina uma senha abaixo"}
					<select
						className="rounded bg-zinc-800 px-2"
						disabled={!p.hasUnlockPassword}
						value={p.idleMinutes ?? 0}
						onChange={(e) => void update({ idleMinutes: Number(e.target.value) })}
					>
						{[0, 1, 5, 10, 15, 30, 60].map((n) => (
							<option key={n} value={n}>
								{n ? n + " min" : "Desligado"}
							</option>
						))}
					</select>
				</label>
			</section>
			<section className="grid gap-3 rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-sm">
				<h2 className="font-semibold">Backup e restauração</h2>
				<p className="text-xs text-zinc-400">
					Use uma senha de pelo menos 10 caracteres para proteger o arquivo. Sem senha, as credenciais ficam
					legíveis. Para restaurar um arquivo protegido, digite a senha dele antes de importar.
				</p>
				<input
					className="rounded border border-zinc-700 bg-zinc-950 p-2"
					placeholder="Senha do arquivo (opcional)"
					type="password"
					autoComplete="off"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
				/>
				<div className="flex gap-3">
					<button
						className="rounded bg-blue-600 px-3 py-2 text-white"
						disabled={busy}
						onClick={() => void backup("export")}
					>
						{password ? "Exportar protegido" : "Exportar sem senha"}
					</button>
					<button disabled={busy} onClick={() => void backup("import")}>
						Restaurar arquivo
					</button>
				</div>
				<span role="status">{message}</span>
			</section>
		</>
	);
}
