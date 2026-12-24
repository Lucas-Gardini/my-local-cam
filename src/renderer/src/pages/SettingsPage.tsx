import { DataSettings } from "../components/DataSettings";
import { type FormEvent, useRef, useState } from "react";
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
	const [pendingMinutes, setPendingMinutes] = useState(0);
	const passwordField = useRef<HTMLInputElement>(null);
	const [passwordMessage, setPasswordMessage] = useState<string | null>(null);

	if (!preferences) return null;

	const passwordsMismatch = newPassword !== confirmPassword;
	const minutes = preferences.hasUnlockPassword ? (preferences.idleMinutes ?? 0) : pendingMinutes;
	const needsPassword = !preferences.hasUnlockPassword && minutes > 0;
	async function changeInterval(value: number) {
		setPasswordMessage(null);
		if (!preferences?.hasUnlockPassword) {
			setPendingMinutes(value);
			if (value) passwordField.current?.focus();
			return;
		}
		try {
			await updatePreferences({ idleMinutes: value });
		} catch {
			setPasswordMessage("Não foi possível alterar o tempo de bloqueio.");
		}
	}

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
			await window.myLocalCam.settings.setUnlockPassword(
				newPassword.trim() ? newPassword : null,
				currentPassword,
			);
			if (needsPassword) {
				try {
					await updatePreferences({ idleMinutes: minutes });
				} catch {
					await silentRefresh();
					setPasswordMessage("Senha salva. Selecione o tempo novamente para ativar o bloqueio.");
					return;
				}
			} else await silentRefresh();
			setPendingMinutes(0);
			setCurrentPassword("");
			setNewPassword("");
			setConfirmPassword("");
			setPasswordMessage(
				needsPassword
					? `Senha salva. Bloqueio ativo após ${minutes} min.`
					: newPassword.trim()
						? "Senha definida."
						: "Senha removida e bloqueio desligado.",
			);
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
			<DataSettings preferences={preferences} update={updatePreferences} />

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
				<label className="flex items-center justify-between gap-2 text-sm">
					Bloqueio por inatividade
					<select
						id="idle-minutes"
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs"
						disabled={passwordBusy}
						value={minutes}
						onChange={(e) => void changeInterval(Number(e.target.value))}
					>
						{[0, 1, 5, 10, 15, 30, 60].map((n) => (
							<option key={n} value={n}>
								{n ? `Após ${n} min` : "Desligado"}
							</option>
						))}
					</select>
				</label>
				<p className="mt-1 mb-4 text-xs text-zinc-400">
					O app oculta as câmeras e pede a senha quando você volta a usar o computador.
				</p>
				<h3 className="mb-1 text-sm font-medium">Senha de desbloqueio</h3>
				<p id="password-help" aria-live="polite" className="mb-2 text-xs text-zinc-400">
					{needsPassword
						? `Para ativar o bloqueio após ${minutes} min, crie e confirme uma senha. Ela também será pedida ao abrir o app.`
						: preferences.hasUnlockPassword
							? "O app pede a senha ao abrir. Remover a senha também desliga o bloqueio por inatividade."
							: "Você pode criar uma senha para abrir o app ou escolher um tempo de bloqueio acima."}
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
						ref={passwordField}
						aria-describedby="password-help"
						required={!preferences.hasUnlockPassword}
						placeholder={
							preferences.hasUnlockPassword ? "Nova senha (deixe em branco para remover)" : "Crie uma senha"
						}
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
						disabled={
							passwordBusy || passwordsMismatch || (!preferences.hasUnlockPassword && !newPassword.trim())
						}
						className="settings-primary self-start"
					>
						{passwordBusy
							? "Salvando…"
							: needsPassword
								? "Salvar senha e ativar bloqueio"
								: preferences.hasUnlockPassword
									? newPassword
										? "Atualizar senha"
										: "Remover senha"
									: "Definir senha"}
					</button>
					{passwordMessage && <p className="text-xs text-zinc-400">{passwordMessage}</p>}
				</form>
			</section>
		</div>
	);
}
