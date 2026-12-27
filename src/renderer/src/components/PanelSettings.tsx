import type { CameraLayout } from "@shared/layout.types";
import type { AppPreferences, MonitorInfo, PanelPreferences, UpdatePreferencesInput } from "@shared/settings.types";
import { useEffect, useState } from "react";
import { Toggle } from "./Toggle";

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
				<p className="mt-0.5 text-xs text-zinc-500">{help}</p>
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
		void update(input).catch(() => setMessage("Não foi possível salvar."));
	}
	const change = (input: Partial<PanelPreferences>) => save({ panel: { ...panel, ...input } });
	const night = !!panel.sleepFrom && !!panel.sleepTo;

	async function choose(id: number, chosen: boolean) {
		setMessage("");
		try {
			setMonitors(await window.myLocalCam.session.chooseMonitor(id, chosen));
		} catch {
			setMessage("Este monitor não está mais conectado.");
		}
	}
	async function openNow() {
		try {
			const open = await window.myLocalCam.session.monitors();
			setMessage(open ? `Janelas abertas nos outros monitores: ${open}.` : "Nenhum outro monitor para abrir.");
		} catch {
			setMessage("Não foi possível abrir as janelas.");
		}
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">Painel e monitores</h2>
				<p className="mt-1 text-xs leading-relaxed text-zinc-500">
					Para uma tela dedicada às câmeras. Junto com <strong className="font-medium">Iniciar com o sistema</strong>, o
					computador liga direto nas imagens. A rotação de layouts fica no diagnóstico, no topo de Ao vivo.
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<Row title="Abrir em tela cheia" help="Com senha, o app abre bloqueado, também em tela cheia. F11 sai.">
					<Toggle
						checked={panel.fullscreen}
						label="Abrir em tela cheia"
						onChange={(fullscreen) => change({ fullscreen })}
					/>
				</Row>
				<Row title="Layout ao abrir" help="Na janela principal.">
					<select
						id="panel-layout"
						aria-label="Layout ao abrir"
						className={`${field} max-w-[45%]`}
						value={layouts.some(({ id }) => id === panel.layoutId) ? (panel.layoutId ?? "") : ""}
						onChange={(event) => change({ layoutId: event.target.value || null })}
					>
						<option value="">O último usado</option>
						{layouts.map(({ id, name }) => (
							<option key={id} value={id}>
								{name}
							</option>
						))}
					</select>
				</Row>
				<Row
					title="Manter a tela ligada"
					help="Enquanto Ao vivo estiver visível. O sistema também não se bloqueia sozinho nesse tempo, mas o bloqueio do app por inatividade continua valendo."
				>
					<Toggle
						checked={panel.keepAwake}
						label="Manter a tela ligada"
						onChange={(keepAwake) => change({ keepAwake })}
					/>
				</Row>
				{panel.keepAwake && (
					<>
						<Row title="Deixar apagar à noite" help="Nesse horário, vale a economia de energia do sistema.">
							<Toggle
								checked={night}
								label="Deixar apagar à noite"
								onChange={(on) => change(on ? { sleepFrom: "23:00", sleepTo: "06:00" } : { sleepFrom: null, sleepTo: null })}
							/>
						</Row>
						{night && (
							<div className="flex items-center justify-end gap-2 text-xs text-zinc-400">
								<span>Das</span>
								<input
									type="time"
									aria-label="Começo do horário"
									className={field}
									value={panel.sleepFrom ?? ""}
									onChange={(event) => event.target.value && change({ sleepFrom: event.target.value })}
								/>
								<span>às</span>
								<input
									type="time"
									aria-label="Fim do horário"
									className={field}
									value={panel.sleepTo ?? ""}
									onChange={(event) => event.target.value && change({ sleepTo: event.target.value })}
								/>
							</div>
						)}
					</>
				)}
				<Row
					title="Reabrir nos outros monitores"
					help="Ao iniciar, abre uma janela em cada monitor marcado, com o último layout escolhido nele."
				>
					<Toggle
						checked={reopenMonitors}
						label="Reabrir nos outros monitores"
						onChange={(on) => save({ reopenMonitors: on })}
					/>
				</Row>
				{monitors.length > 1 ? (
					<fieldset>
						<legend className="text-sm font-medium text-zinc-100">Monitores</legend>
						<div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-300">
							{monitors.map(({ id, name, size, main, chosen }) => (
								<label key={id} className="inline-flex items-center gap-2">
									<input
										type="checkbox"
										checked={chosen || main}
										disabled={main}
										onChange={(event) => void choose(id, event.target.checked)}
									/>
									{name} <span className="text-zinc-500">{main ? "janela principal" : size}</span>
								</label>
							))}
							<button type="button" className="settings-secondary" onClick={() => void openNow()}>
								Abrir agora
							</button>
						</div>
					</fieldset>
				) : (
					<p className="text-xs text-zinc-500">
						Só há um monitor conectado. Os outros aparecem aqui quando forem ligados.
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
