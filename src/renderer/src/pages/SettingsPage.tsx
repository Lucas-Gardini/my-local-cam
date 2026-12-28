import { type FormEvent, useRef, useState } from "react";
import { AlertSettings } from "../components/AlertSettings";
import { AutoBackupSettings } from "../components/AutoBackupSettings";
import { CaptureSettings } from "../components/CaptureSettings";
import { DataSettings } from "../components/DataSettings";
import { FloatingSettings } from "../components/FloatingSettings";
import { HistorySettings } from "../components/HistorySettings";
import { LogSettings } from "../components/LogSettings";
import { PanelSettings } from "../components/PanelSettings";
import { RemoteSettings } from "../components/RemoteSettings";
import { UpdateSettings } from "../components/UpdateSettings";
import { Toggle } from "../components/Toggle";
import type { CameraLayout } from "@shared/layout.types";
import { useUnsaved } from "../lib/unsaved";
import type { useSettings } from "../stores/settingsStore";

interface SettingsPageProps {
	settingsState: ReturnType<typeof useSettings>;
	layouts: CameraLayout[];
	onShowShortcuts: () => void;
}

export function SettingsPage({ settingsState, layouts, onShowShortcuts }: SettingsPageProps) {
	const { preferences, updatePreferences, silentRefresh } = settingsState;

	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [passwordBusy, setPasswordBusy] = useState(false);
	const [pendingMinutes, setPendingMinutes] = useState(0);
	const passwordField = useRef<HTMLInputElement>(null);
	const [passwordMessage, setPasswordMessage] = useState<string | null>(null);

	useUnsaved(!!(currentPassword || newPassword || confirmPassword || pendingMinutes));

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

	const inputClasses =
		"w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none";

	return (
		<div className="mx-auto flex w-full max-w-4xl flex-col px-6 py-8 pb-12 text-zinc-100">
			<header className="pb-7">
				<div className="eyebrow">Preferências</div>
				<h1 className="mt-1 text-3xl font-bold tracking-tight text-zinc-100">Configurações</h1>
				<p className="mt-1.5 text-sm text-zinc-400">
					Comportamento do app, qualidade das transmissões, backup e desbloqueio. Tudo fica salvo
					nesta máquina.
				</p>
			</header>

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">Geral</h2>
					<p className="mt-1 text-xs leading-relaxed text-zinc-500">
						Como o MyLocalCam se comporta quando o computador liga.
					</p>
				</div>
				<div className="flex flex-col gap-5">
					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">Iniciar com o sistema</div>
							<p className="mt-0.5 text-xs text-zinc-500">
								Abre junto com o sistema, direto no layout padrão.
							</p>
						</div>
						<Toggle
							checked={preferences.autostart}
							label="Iniciar com o sistema"
							onChange={(checked) => void updatePreferences({ autostart: checked })}
						/>
					</div>
					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">Atalhos do teclado</div>
							<p className="mt-0.5 text-xs text-zinc-500">
								Em qualquer tela, pressione ? para ver a lista.
							</p>
						</div>
						<button type="button" className="settings-secondary shrink-0" onClick={onShowShortcuts}>
							Ver atalhos
						</button>
					</div>
				</div>
			</section>

			<PanelSettings preferences={preferences} layouts={layouts} update={updatePreferences} />

			<UpdateSettings preferences={preferences} update={updatePreferences} />

			<DataSettings preferences={preferences} update={updatePreferences} />

			<AutoBackupSettings />

			<AlertSettings alerts={preferences.offlineAlerts} update={updatePreferences} />

			<HistorySettings />

			<FloatingSettings idleLock={!!preferences.idleMinutes} />

			<RemoteSettings />

			<CaptureSettings preferences={preferences} update={updatePreferences} />

			<LogSettings />

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">Segurança</h2>
					<p className="mt-1 text-xs leading-relaxed text-zinc-500">
						O app oculta as câmeras e pede a senha quando você volta a usar o computador.
					</p>
				</div>

				<div className="flex flex-col gap-5">
					<div className="flex items-center justify-between gap-4">
						<div>
							<label htmlFor="idle-minutes" className="text-sm font-medium text-zinc-100">
								Bloqueio por inatividade
							</label>
							<p className="mt-0.5 text-xs text-zinc-500">
								Tempo ocioso antes de exigir a senha novamente.
							</p>
						</div>
						<select
							id="idle-minutes"
							className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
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
					</div>

					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">Bloquear junto com o sistema</div>
							<p className="mt-0.5 text-xs text-zinc-500">
								{!preferences.systemLockReadable
									? "Indisponível: instale o dbus-monitor e abra o app de novo."
									: preferences.hasUnlockPassword
										? "Ao bloquear o computador, o app também bloqueia, mesmo com alguém assistindo pela câmera flutuante ou por outro aparelho."
										: "Crie uma senha abaixo para usar esta opção."}
							</p>
						</div>
						<Toggle
							checked={preferences.lockWithSystem}
							disabled={!preferences.hasUnlockPassword || !preferences.systemLockReadable}
							label="Bloquear junto com o sistema"
							onChange={(lockWithSystem) => void updatePreferences({ lockWithSystem })}
						/>
					</div>

					<div className="border-t border-zinc-800/70 pt-5">
						<h3 className="text-sm font-medium text-zinc-100">Senha de desbloqueio</h3>
						<p id="password-help" aria-live="polite" className="mb-3 mt-1 text-xs text-zinc-500">
							{needsPassword
								? `Para ativar o bloqueio após ${minutes} min, crie e confirme uma senha. Ela também será pedida ao abrir o app.`
								: preferences.hasUnlockPassword
									? "O app pede a senha ao abrir. Para bloquear na hora, use o cadeado no topo ou Ctrl+Shift+L. Remover a senha desliga todos os bloqueios."
									: "Você pode criar uma senha para abrir o app ou escolher um tempo de bloqueio acima."}
						</p>
						<form onSubmit={handlePasswordSubmit} className="flex flex-col gap-2.5">
							{preferences.hasUnlockPassword && (
								<input
									type="password"
									required
									placeholder="Senha atual"
									value={currentPassword}
									onChange={(event) => setCurrentPassword(event.target.value)}
									className={inputClasses}
								/>
							)}
							<input
								type="password"
								ref={passwordField}
								aria-describedby="password-help"
								required={!preferences.hasUnlockPassword}
								placeholder={
									preferences.hasUnlockPassword
										? "Nova senha (deixe em branco para remover)"
										: "Crie uma senha"
								}
								value={newPassword}
								onChange={(event) => setNewPassword(event.target.value)}
								className={inputClasses}
							/>
							<input
								type="password"
								placeholder="Confirmar nova senha"
								value={confirmPassword}
								onChange={(event) => setConfirmPassword(event.target.value)}
								className={inputClasses}
							/>
							{passwordsMismatch && (
								<p className="text-xs text-red-400">As senhas não coincidem.</p>
							)}
							<div className="pt-1">
								<button
									type="submit"
									disabled={
										passwordBusy ||
										passwordsMismatch ||
										(!preferences.hasUnlockPassword && !newPassword.trim())
									}
									className="settings-primary"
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
							</div>
							{passwordMessage && (
								<p className="text-xs text-zinc-400">{passwordMessage}</p>
							)}
						</form>
					</div>
				</div>
			</section>
		</div>
	);
}
