import { t } from "@shared/i18n";
import { type FormEvent, useContext, useRef, useState } from "react";
import { AlertSettings } from "../components/AlertSettings";
import { AutoBackupSettings } from "../components/AutoBackupSettings";
import { CaptureSettings } from "../components/CaptureSettings";
import { DataSettings } from "../components/DataSettings";
import { FloatingSettings } from "../components/FloatingSettings";
import { HistorySettings } from "../components/HistorySettings";
import { LogSettings } from "../components/LogSettings";
import { PanelSettings } from "../components/PanelSettings";
import { RecordingSettings } from "../components/RecordingSettings";
import { OutsideSettings } from "../components/OutsideSettings";
import { RemoteSettings } from "../components/RemoteSettings";
import { Scope } from "../components/Scope";
import { ServerSettings } from "../components/ServerSettings";
import { UpdateSettings } from "../components/UpdateSettings";
import { Toggle } from "../components/Toggle";
import type { CameraLayout } from "@shared/layout.types";
import { useUnsaved } from "../lib/unsaved";
import { ServerContext, useServer } from "../stores/serverStore";
import type { useSettings } from "../stores/settingsStore";

interface SettingsPageProps {
	settingsState: ReturnType<typeof useSettings>;
	layouts: CameraLayout[];
	onShowShortcuts: () => void;
}

export function SettingsPage({ settingsState, layouts, onShowShortcuts }: SettingsPageProps) {
	const { preferences, updatePreferences, silentRefresh } = settingsState;
	const place = useContext(ServerContext);
	const server = useServer();
	/** What is kept in the server can only be seen and changed with it. */
	const reachable = !server || server.link === "connected";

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
			setPasswordMessage(t("Não foi possível alterar o tempo de bloqueio."));
		}
	}

	async function handlePasswordSubmit(event: FormEvent) {
		event.preventDefault();
		if (!preferences) return;
		if (passwordsMismatch) {
			setPasswordMessage(t("As senhas não coincidem."));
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
					setPasswordMessage(t("Senha salva. Selecione o tempo novamente para ativar o bloqueio."));
					return;
				}
			} else await silentRefresh();
			setPendingMinutes(0);
			setCurrentPassword("");
			setNewPassword("");
			setConfirmPassword("");
			setPasswordMessage(
				needsPassword
					? t("Senha salva. Bloqueio ativo após {0} min.", minutes)
					: newPassword.trim()
						? t("Senha definida.")
						: t("Senha removida e bloqueio desligado."),
			);
		} catch (error) {
			setPasswordMessage(error instanceof Error ? error.message : String(error));
		} finally {
			setPasswordBusy(false);
		}
	}

	const inputClasses =
		"w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none";

	return (
		<div className="settings-page mx-auto flex w-full max-w-4xl flex-col px-6 py-8 pb-12 text-zinc-100">
			<header className="pb-7">
				<div className="eyebrow">{t("Preferências")}</div>
				<h1 className="mt-1 text-3xl font-bold tracking-tight text-zinc-100">{t("Configurações")}</h1>
				<p className="mt-1.5 text-sm text-zinc-400">
					{server
						? t("Cada grupo diz se vale no servidor ou só neste computador.")
						: t("Comportamento do app, qualidade das transmissões, backup e desbloqueio. Tudo fica salvo nesta máquina.")}
				</p>
			</header>

			{place && <ServerSettings server={place} />}
			{server && reachable && <RecordingSettings />}

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Geral")}</h2>
					<Scope />
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("Como o MyLocalCam se comporta quando o computador liga.")}
					</p>
				</div>
				<div className="flex flex-col gap-5">
					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{t("Iniciar com o sistema")}</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								{t("Abre junto com o sistema, direto no layout padrão.")}
							</p>
						</div>
						<Toggle
							checked={preferences.autostart}
							label={t("Iniciar com o sistema")}
							onChange={(checked) => void updatePreferences({ autostart: checked })}
						/>
					</div>
					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{t("Atalhos do teclado")}</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								{t("Em qualquer tela, pressione ? para ver a lista.")}
							</p>
						</div>
						<button type="button" className="settings-secondary shrink-0" onClick={onShowShortcuts}>
							{t("Ver atalhos")}
						</button>
					</div>
				</div>
			</section>

			<PanelSettings preferences={preferences} layouts={layouts} update={updatePreferences} />

			<UpdateSettings preferences={preferences} update={updatePreferences} />

			<DataSettings preferences={preferences} update={updatePreferences} />

			<AutoBackupSettings />

			{reachable && (
				<>
					<AlertSettings alerts={preferences.offlineAlerts} update={updatePreferences} />
					<HistorySettings />
				</>
			)}

			<FloatingSettings key={String(reachable)} idleLock={!!preferences.idleMinutes} />

			{reachable && <RemoteSettings />}
			{server && reachable && <OutsideSettings />}

			<CaptureSettings preferences={preferences} update={updatePreferences} />

			<LogSettings />

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Segurança")}</h2>
					<Scope />
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("O app oculta as câmeras e pede a senha quando você volta a usar o computador.")}
					</p>
				</div>

				<div className="flex flex-col gap-5">
					<div className="flex items-center justify-between gap-4">
						<div>
							<label htmlFor="idle-minutes" className="text-sm font-medium text-zinc-100">
								{t("Bloqueio por inatividade")}
							</label>
							<p className="mt-0.5 text-xs text-zinc-400">
								{t("Tempo ocioso antes de exigir a senha novamente.")}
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
									{n ? t("Após {0} min", n) : t("Desligado")}
								</option>
							))}
						</select>
					</div>

					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{t("Bloquear junto com o sistema")}</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								{!preferences.systemLockReadable
									? t("Indisponível: instale o dbus-monitor e abra o app de novo.")
									: preferences.hasUnlockPassword
										? t("Ao bloquear o computador, o app também bloqueia, mesmo com alguém assistindo pela câmera flutuante ou por outro aparelho.")
										: t("Crie uma senha abaixo para usar esta opção.")}
							</p>
						</div>
						<Toggle
							checked={preferences.lockWithSystem}
							disabled={!preferences.hasUnlockPassword || !preferences.systemLockReadable}
							label={t("Bloquear junto com o sistema")}
							onChange={(lockWithSystem) => void updatePreferences({ lockWithSystem })}
						/>
					</div>

					<div className="border-t border-zinc-800/70 pt-5">
						<h3 className="text-sm font-medium text-zinc-100">{t("Senha de desbloqueio")}</h3>
						<p id="password-help" aria-live="polite" className="mb-3 mt-1 text-xs text-zinc-400">
							{needsPassword
								? t("Para ativar o bloqueio após {0} min, crie e confirme uma senha. Ela também será pedida ao abrir o app.", minutes)
								: preferences.hasUnlockPassword
									? t("O app pede a senha ao abrir. Para bloquear na hora, use o cadeado no topo ou Ctrl+Shift+L. Remover a senha desliga todos os bloqueios.")
									: t("Você pode criar uma senha para abrir o app ou escolher um tempo de bloqueio acima.")}
						</p>
						<form onSubmit={handlePasswordSubmit} className="flex flex-col gap-2.5">
							{preferences.hasUnlockPassword && (
								<input
									type="password"
									required
									placeholder={t("Senha atual")}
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
										? t("Nova senha (deixe em branco para remover)")
										: t("Crie uma senha")
								}
								value={newPassword}
								onChange={(event) => setNewPassword(event.target.value)}
								className={inputClasses}
							/>
							<input
								type="password"
								placeholder={t("Confirmar nova senha")}
								value={confirmPassword}
								onChange={(event) => setConfirmPassword(event.target.value)}
								className={inputClasses}
							/>
							{passwordsMismatch && (
								<p className="text-xs text-red-400">{t("As senhas não coincidem.")}</p>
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
										? t("Salvando…")
										: needsPassword
											? t("Salvar senha e ativar bloqueio")
											: preferences.hasUnlockPassword
												? newPassword
													? t("Atualizar senha")
													: t("Remover senha")
												: t("Definir senha")}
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
