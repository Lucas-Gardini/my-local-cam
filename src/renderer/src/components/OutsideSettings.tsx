import { t } from "@shared/i18n";
import type { OutsideFailure, OutsideState } from "@shared/outside.types";
import { bridgeCommand, isNewer } from "@shared/versions";
import { type FormEvent, useEffect, useState } from "react";
import { errorText } from "../lib/errorText";
import { useUnsaved } from "../lib/unsaved";
import { useOutside } from "../stores/outsideStore";
import { useServer } from "../stores/serverStore";
import { Command, Copy } from "./Copy";
import { OutsideDevices } from "./OutsideDevices";
import { Scope } from "./Scope";
import { Toggle } from "./Toggle";

const COMMANDS = `sudo apt install ./MyLocalCam-Bridge-*.deb\nsudo mylocalcam-bridge setup ${t("cameras.exemplo.com")}`;
const failures: Record<OutsideFailure, string> = {
	unreachable: t("A VPS não responde."),
	identity: t("A identidade da VPS mudou. Por segurança, a ligação foi recusada."),
	refused: t("A VPS não aceita mais este servidor. Gere outro código nela com: sudo mylocalcam-bridge link"),
	busy: t("A ligação anterior ainda está aberta na VPS. Tentando de novo."),
	"no-ssh": t("Falta o programa ssh no servidor."),
};
const statuses: Record<OutsideState["status"], string> = {
	off: t("Desligado"),
	connecting: t("Ligando à VPS…"),
	connected: t("Ligado à VPS"),
};

/** Only with the recording server in use. */
export function OutsideSettings() {
	const [state, setState] = useOutside();
	const [code, setCode] = useState("");
	const [relinking, setRelinking] = useState(false);
	const [leaving, setLeaving] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	useUnsaved(!!code);
	const { outside } = window.myLocalCam;
	const newest = useServer()?.newest;
	// Null: too old to say which.
	const behind = !!newest && !!state?.link && state.version !== undefined && (state.version === null || isNewer(newest, state.version));
	useEffect(() => {
		if (!behind) return;
		// Until the command is run there. Looking makes the server ask the VPS again.
		const timer = window.setInterval(() => void window.myLocalCam.outside.state().then(setState, () => {}), 20_000);
		return () => window.clearInterval(timer);
	}, [behind, setState]);
	if (!state) return null;
	const { link, enabled, status, failure } = state;

	async function run(work: () => Promise<OutsideState>) {
		setBusy(true);
		setError("");
		try {
			setState(await work());
			return true;
		} catch (problem) {
			setError(errorText(problem));
			return false;
		} finally {
			setBusy(false);
		}
	}
	async function join(event: FormEvent) {
		event.preventDefault();
		if (!(await run(() => outside.link(code)))) return;
		setCode("");
		setRelinking(false);
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Acesso fora de casa")}</h2>
				<Scope server />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Experimental. Um endereço na internet, por uma VPS sua, sem abrir portas no roteador.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				{link && (
					<>
						<div className="flex items-center justify-between gap-4">
							<div className="min-w-0">
								<div className="select-text break-all text-sm font-medium text-zinc-100">https://{link.name}</div>
								<p role="status" className="mt-0.5 text-xs text-zinc-400">
									{statuses[status]}
								</p>
							</div>
							<Toggle
								checked={enabled}
								label={t("Acesso fora de casa")}
								onChange={(on) => void run(() => outside.enable(on))}
							/>
						</div>
						{failure && <p className="text-xs text-amber-300">{failures[failure]}</p>}
						{behind && (
							<div role="group" aria-label={t("Versão da VPS")} className="flex flex-col gap-2.5 text-xs leading-relaxed text-zinc-400">
								<p>
									{state.version
										? t("A VPS usa a versão {0}. A mais nova é a {1}. Para atualizar, rode nela:", state.version, newest)
										: t("A VPS usa uma versão anterior à 0.53. A mais nova é a {0}. Para atualizar, rode nela:", newest)}
								</p>
								<Command text={bridgeCommand(state.version ?? null, newest)} onError={setError} />
							</div>
						)}
						<p className="text-xs leading-relaxed text-zinc-400">
							{t("Cada celular vê ao vivo só as câmeras que você escolher para ele. O resto começa desligado, e nenhuma configuração muda por fora.")}
						</p>
						<OutsideDevices state={state} name={link.name} busy={busy} run={run} />
						<div className="flex flex-wrap items-center gap-2.5">
							<Copy text={`https://${link.name}`} label={t("Copiar endereço")} onError={setError} />
							{!relinking && (
								<button type="button" className="settings-secondary" onClick={() => setRelinking(true)}>
									{t("Trocar o código da VPS")}
								</button>
							)}
							{leaving ? (
								<>
									<button
										type="button"
										className="settings-secondary"
										disabled={busy}
										onClick={() => void run(outside.forget).then(() => setLeaving(false))}
									>
										{t("Confirmar: desvincular")}
									</button>
									<button type="button" className="settings-secondary" onClick={() => setLeaving(false)}>
										{t("Cancelar")}
									</button>
								</>
							) : (
								<button type="button" className="settings-secondary" onClick={() => setLeaving(true)}>
									{t("Desvincular")}
								</button>
							)}
						</div>
					</>
				)}
				{(!link || relinking) && (
					<form onSubmit={(event) => void join(event)} className="flex flex-col gap-3">
						{!link && (
							<>
								<p className="text-xs leading-relaxed text-zinc-400">
									{t("No DNS, aponte um subdomínio para a VPS. Depois, nela, rode os comandos abaixo com o pacote da página de versões, trocando o endereço pelo seu:")}
								</p>
								<pre className="select-text whitespace-pre-wrap break-all font-mono text-xs text-zinc-300">{COMMANDS}</pre>
								<Copy text={COMMANDS} label={t("Copiar comandos")} onError={setError} />
							</>
						)}
						<label htmlFor="outside-code" className="text-sm font-medium text-zinc-100">
							{t("Código da VPS")}
						</label>
						<textarea
							id="outside-code"
							rows={3}
							spellCheck={false}
							autoComplete="off"
							maxLength={4096}
							value={code}
							onChange={(event) => setCode(event.target.value)}
							className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
						/>
						<div className="flex flex-wrap gap-2.5">
							<button type="submit" className="settings-primary" disabled={busy || !code.trim()}>
								{busy ? t("Vinculando…") : t("Vincular")}
							</button>
							{relinking && (
								<button
									type="button"
									className="settings-secondary"
									onClick={() => {
										setCode("");
										setRelinking(false);
									}}
								>
									{t("Cancelar")}
								</button>
							)}
						</div>
					</form>
				)}
				{error && (
					<p role="alert" className="text-xs text-red-400">
						{error}
					</p>
				)}
			</div>
		</section>
	);
}
