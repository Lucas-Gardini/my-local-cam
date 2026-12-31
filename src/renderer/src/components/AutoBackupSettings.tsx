import { locale, t } from "@shared/i18n";
import { AUTO_BACKUP_KEEP, type AutoBackupState } from "@shared/autoBackup";
import { type FormEvent, useState } from "react";
import { useUnsaved } from "../lib/unsaved";
import { useServer } from "../stores/serverStore";
import { useAutoBackup } from "../stores/autoBackupStore";
import { Scope } from "./Scope";

const field =
	"w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none";

export function AutoBackupSettings() {
	const state = useAutoBackup();
	const server = useServer();
	const [password, setPassword] = useState("");
	const [again, setAgain] = useState("");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");
	useUnsaved(!!(password || again));
	const { autoBackup } = window.myLocalCam;

	async function run(action: () => Promise<AutoBackupState>, done: (state: AutoBackupState) => string) {
		setBusy(true);
		setMessage("");
		try {
			const next = await action();
			setMessage(next.problem ? "" : done(next));
			return next;
		} catch {
			setMessage(t("Não foi possível concluir a operação."));
			return null;
		} finally {
			setBusy(false);
		}
	}
	async function enable(event: FormEvent) {
		event.preventDefault();
		const next = await run(
			() => autoBackup.enable(password),
			({ on }) => (on ? t("Backup automático ativado.") : t("Nenhuma pasta escolhida.")),
		);
		if (!next?.on) return;
		setPassword("");
		setAgain("");
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Backup automático")}</h2>
				<Scope />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Uma cópia protegida por senha, no máximo uma vez por dia e só quando algo mudou. Ficam as")}{" "}
					{AUTO_BACKUP_KEEP} {t("mais novas.")}
				</p>
				{server && (
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("Guarda o cadastro deste computador, e não o do servidor. Para o dele, use Backup e restauração.")}
					</p>
				)}
			</div>
			{state?.on ? (
				<div className="flex flex-col gap-3">
					<div className="flex items-center justify-between gap-4">
						<div className="min-w-0">
							<div className="text-sm font-medium text-zinc-100">{t("Pasta das cópias")}</div>
							<p className="mt-0.5 break-all text-xs text-zinc-400">{state.folder}</p>
							<p className="mt-0.5 text-xs text-zinc-400">
								{state.lastAt
									? t("Última cópia: {0}", new Date(state.lastAt).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }))
									: t("Nenhuma cópia nesta pasta ainda.")}
							</p>
						</div>
						<button
							type="button"
							className="settings-secondary shrink-0"
							disabled={busy}
							onClick={() => void run(autoBackup.chooseFolder, () => "")}
						>
							{t("Trocar pasta")}
						</button>
					</div>
					{state.problem && (
						<p role="alert" className="text-xs text-red-400">
							{state.problem}
						</p>
					)}
					<div className="flex flex-wrap gap-2.5">
						<button
							type="button"
							className="settings-primary"
							disabled={busy}
							onClick={() => void run(autoBackup.run, () => t("Cópia salva."))}
						>
							{t("Fazer cópia agora")}
						</button>
						<button
							type="button"
							className="settings-secondary"
							disabled={busy}
							onClick={() => void run(autoBackup.disable, () => t("Desligado. As cópias já feitas continuam na pasta."))}
						>
							{t("Desligar")}
						</button>
					</div>
					<p className="text-xs text-zinc-400">
						{t("Para restaurar, use")} <strong className="font-medium text-zinc-300">{t("Restaurar arquivo")}</strong> {t("acima com a senha das cópias. Para trocar a senha, desligue e ative de novo.")}
					</p>
				</div>
			) : (
				<form onSubmit={(event) => void enable(event)} className="flex flex-col gap-2.5">
					<input
						type="password"
						autoComplete="off"
						aria-label={t("Senha das cópias")}
						placeholder={t("Senha das cópias (mínimo de 10 caracteres)")}
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						className={field}
					/>
					<input
						type="password"
						autoComplete="off"
						aria-label={t("Confirmar senha das cópias")}
						placeholder={t("Confirmar senha das cópias")}
						value={again}
						onChange={(event) => setAgain(event.target.value)}
						className={field}
					/>
					{again && password !== again && <p className="text-xs text-red-400">{t("As senhas não coincidem.")}</p>}
					<p className="text-xs text-zinc-400">
						{t("Guarde esta senha fora do computador. Sem ela, não há como abrir as cópias.")}
					</p>
					<div>
						<button
							type="submit"
							className="settings-primary"
							disabled={busy || password.length < 10 || password !== again}
						>
							{t("Escolher pasta e ativar")}
						</button>
					</div>
				</form>
			)}
			{message && (
				<p role="status" className="text-xs text-zinc-400 md:col-start-2">
					{message}
				</p>
			)}
		</section>
	);
}
