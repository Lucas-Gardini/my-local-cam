import { type FormEvent, useState } from "react";
import type { useSettings } from "../stores/settingsStore";

interface SettingsPageProps {
	settingsState: ReturnType<typeof useSettings>;
}

export function SettingsPage({ settingsState }: SettingsPageProps) {
	const { preferences, updatePreferences, silentRefresh } = settingsState;

	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [passwordBusy, setPasswordBusy] = useState(false);
	const [passwordMessage, setPasswordMessage] = useState<string | null>(null);

	if (!preferences) return null;

	const passwordsMismatch = newPassword.trim() !== "" && newPassword !== confirmPassword;

	async function handlePasswordSubmit(event: FormEvent) {
		event.preventDefault();
		if (!preferences) return;
		if (passwordsMismatch) {
			setPasswordMessage("As senhas não coincidem.");
			return;
		}
		setPasswordBusy(true);
		setPasswordMessage(null);
		try {
			if (preferences.hasUnlockPassword) {
				const ok = await window.myLocalCam.settings.verifyUnlockPassword(currentPassword);
				if (!ok) {
					setPasswordMessage("Senha atual incorreta.");
					return;
				}
			}
			await window.myLocalCam.settings.setUnlockPassword(newPassword.trim() ? newPassword : null);
			await silentRefresh();
			setCurrentPassword("");
			setNewPassword("");
			setConfirmPassword("");
			setPasswordMessage(newPassword.trim() ? "Senha definida." : "Senha removida.");
		} catch (error) {
			setPasswordMessage(error instanceof Error ? error.message : String(error));
		} finally {
			setPasswordBusy(false);
		}
	}

	return (
		<div className="mx-auto flex max-w-3xl flex-col gap-6 pb-8 text-zinc-100">
			<section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<h2 className="mb-2 text-sm font-semibold text-zinc-300">Geral</h2>
				<label className="flex items-center justify-between gap-2 text-sm">
					Iniciar com o Windows
					<input
						type="checkbox"
						checked={preferences.autostart}
						onChange={(event) => void updatePreferences({ autostart: event.target.checked })}
					/>
				</label>
			</section>

			<section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<h2 className="mb-2 text-sm font-semibold text-zinc-300">Câmeras</h2>
				<p className="mb-2 text-xs text-zinc-500">Qualidade padrão ao abrir uma câmera.</p>
				<div className="flex gap-2">
					<button
						type="button"
						onClick={() => void updatePreferences({ defaultQuality: "high" })}
						className={`rounded-md px-3 py-1.5 text-xs font-medium ${
							preferences.defaultQuality === "high"
								? "bg-zinc-100 text-zinc-900"
								: "border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
						}`}
					>
						HD
					</button>
					<button
						type="button"
						onClick={() => void updatePreferences({ defaultQuality: "low" })}
						className={`rounded-md px-3 py-1.5 text-xs font-medium ${
							preferences.defaultQuality === "low"
								? "bg-zinc-100 text-zinc-900"
								: "border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
						}`}
					>
						SD
					</button>
				</div>
			</section>

			<section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<h2 className="mb-2 text-sm font-semibold text-zinc-300">Segurança</h2>
				<p className="mb-2 text-xs text-zinc-500">
					{preferences.hasUnlockPassword
						? "Senha de desbloqueio ativa — pedida sempre que o app abre."
						: "Sem senha de desbloqueio — o app abre direto."}
				</p>
				<form onSubmit={handlePasswordSubmit} className="flex flex-col gap-2">
					{preferences.hasUnlockPassword && (
						<input
							type="password"
							required
							placeholder="Senha atual"
							value={currentPassword}
							onChange={(event) => setCurrentPassword(event.target.value)}
							className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
						/>
					)}
					<input
						type="password"
						placeholder="Nova senha (deixe em branco pra remover)"
						value={newPassword}
						onChange={(event) => setNewPassword(event.target.value)}
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>
					<input
						type="password"
						placeholder="Confirmar nova senha"
						value={confirmPassword}
						onChange={(event) => setConfirmPassword(event.target.value)}
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>
					{passwordsMismatch && <p className="text-xs text-red-400">As senhas não coincidem.</p>}
					<button
						type="submit"
						disabled={passwordBusy || passwordsMismatch}
						className="self-start rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
					>
						{passwordBusy ? "Salvando…" : preferences.hasUnlockPassword ? "Atualizar senha" : "Definir senha"}
					</button>
					{passwordMessage && <p className="text-xs text-zinc-400">{passwordMessage}</p>}
				</form>
			</section>
		</div>
	);
}
