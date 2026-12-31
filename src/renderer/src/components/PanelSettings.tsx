import { t } from "@shared/i18n";
import type { CameraLayout } from "@shared/layout.types";
import type { AppPreferences, MonitorInfo, PanelPreferences, UpdatePreferencesInput } from "@shared/settings.types";
import { useEffect, useState } from "react";
import { Toggle } from "./Toggle";
import { Scope } from "./Scope";

interface PanelSettingsProps {
	preferences: AppPreferences;
	layouts: CameraLayout[];
	update: (input: UpdatePreferencesInput) => Promise<void>;
}

const field =
	"shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none";

function Row({ title, help, children }: { title: string; help: string; children: React.ReactNode }) {
	return (
		<div className="flex items-center justify-between gap-4">
			<div>
				<div className="text-sm font-medium text-zinc-100">{title}</div>
				<p className="mt-0.5 text-xs text-zinc-400">{help}</p>
			</div>
			{children}
		</div>
	);
}

/** For a screen dedicated to the cameras, and for more than one monitor. */
export function PanelSettings({ preferences: { panel, reopenMonitors }, layouts, update }: PanelSettingsProps) {
	const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
	const [message, setMessage] = useState("");
	useEffect(() => {
		void window.myLocalCam.session
			.monitorList()
			.then(setMonitors)
			.catch(() => {});
	}, []);

	function save(input: UpdatePreferencesInput) {
		setMessage("");
		void update(input).catch(() => setMessage(t("Não foi possível salvar.")));
	}
	const change = (input: Partial<PanelPreferences>) => save({ panel: { ...panel, ...input } });
	const night = !!panel.sleepFrom && !!panel.sleepTo;

	async function choose(id: number, chosen: boolean) {
		setMessage("");
		try {
			setMonitors(await window.myLocalCam.session.chooseMonitor(id, chosen));
		} catch {
			setMessage(t("Este monitor não está mais conectado."));
		}
	}
	async function openNow() {
		try {
			const open = await window.myLocalCam.session.monitors();
			setMessage(open ? t("Janelas abertas nos outros monitores: {0}.", open) : t("Nenhum outro monitor para abrir."));
		} catch {
			setMessage(t("Não foi possível abrir as janelas."));
		}
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Painel e monitores")}</h2>
				<Scope />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Para uma tela dedicada às câmeras. Junto com")} <strong className="font-medium">{t("Iniciar com o sistema")}</strong>{t(", o computador liga direto nas imagens. A rotação de layouts fica no diagnóstico, no topo de Ao vivo.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<Row title={t("Abrir em tela cheia")} help={t("Com senha, o app abre bloqueado, também em tela cheia. F11 sai.")}>
					<Toggle
						checked={panel.fullscreen}
						label={t("Abrir em tela cheia")}
						onChange={(fullscreen) => change({ fullscreen })}
					/>
				</Row>
				<Row title={t("Layout ao abrir")} help={t("Na janela principal.")}>
					<select
						id="panel-layout"
						aria-label={t("Layout ao abrir")}
						className={`${field} max-w-[45%]`}
						value={layouts.some(({ id }) => id === panel.layoutId) ? (panel.layoutId ?? "") : ""}
						onChange={(event) => change({ layoutId: event.target.value || null })}
					>
						<option value="">{t("O último usado")}</option>
						{layouts.map(({ id, name }) => (
							<option key={id} value={id}>
								{name}
							</option>
						))}
					</select>
				</Row>
				<Row
					title={t("Manter a tela ligada")}
					help={t("Enquanto Ao vivo estiver visível. O sistema também não se bloqueia sozinho nesse tempo, mas o bloqueio do app por inatividade continua valendo.")}
				>
					<Toggle
						checked={panel.keepAwake}
						label={t("Manter a tela ligada")}
						onChange={(keepAwake) => change({ keepAwake })}
					/>
				</Row>
				{panel.keepAwake && (
					<>
						<Row title={t("Deixar apagar à noite")} help={t("Nesse horário, vale a economia de energia do sistema.")}>
							<Toggle
								checked={night}
								label={t("Deixar apagar à noite")}
								onChange={(on) => change(on ? { sleepFrom: "23:00", sleepTo: "06:00" } : { sleepFrom: null, sleepTo: null })}
							/>
						</Row>
						{night && (
							<div className="flex items-center justify-end gap-2 text-xs text-zinc-400">
								<span>{t("Das")}</span>
								<input
									type="time"
									aria-label={t("Começo do horário")}
									className={field}
									value={panel.sleepFrom ?? ""}
									onChange={(event) => event.target.value && change({ sleepFrom: event.target.value })}
								/>
								<span>{t("às")}</span>
								<input
									type="time"
									aria-label={t("Fim do horário")}
									className={field}
									value={panel.sleepTo ?? ""}
									onChange={(event) => event.target.value && change({ sleepTo: event.target.value })}
								/>
							</div>
						)}
					</>
				)}
				<Row
					title={t("Reabrir nos outros monitores")}
					help={t("Ao iniciar, abre uma janela em cada monitor marcado, com o último layout escolhido nele.")}
				>
					<Toggle
						checked={reopenMonitors}
						label={t("Reabrir nos outros monitores")}
						onChange={(on) => save({ reopenMonitors: on })}
					/>
				</Row>
				{monitors.length > 1 ? (
					<fieldset>
						<legend className="text-sm font-medium text-zinc-100">{t("Monitores")}</legend>
						<div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-300">
							{monitors.map(({ id, name, size, main, chosen }) => (
								<label key={id} className="inline-flex items-center gap-2">
									<input
										type="checkbox"
										checked={chosen || main}
										disabled={main}
										onChange={(event) => void choose(id, event.target.checked)}
									/>
									{name} <span className="text-zinc-400">{main ? t("janela principal") : size}</span>
								</label>
							))}
							<button type="button" className="settings-secondary" onClick={() => void openNow()}>
								{t("Abrir agora")}
							</button>
						</div>
					</fieldset>
				) : (
					<p className="text-xs text-zinc-400">
						{t("Só há um monitor conectado. Os outros aparecem aqui quando forem ligados.")}
					</p>
				)}
				{message && (
					<p role="status" className="text-xs text-zinc-400">
						{message}
					</p>
				)}
			</div>
		</section>
	);
}
