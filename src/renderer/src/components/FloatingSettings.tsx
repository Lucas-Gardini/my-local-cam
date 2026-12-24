import type { FloatingPreferences, FloatingShortcut } from "@shared/floating.types";
import { formatShortcut, shortcutFromKey } from "@shared/shortcut";
import { useState } from "react";
import { useFloating } from "../stores/floatingStore";
import { Toggle } from "./Toggle";

const actions: { name: FloatingShortcut; label: string }[] = [
	{ name: "toggleShortcut", label: "Mostrar ou esconder" },
	{ name: "nextShortcut", label: "Próxima câmera" },
];

export function FloatingSettings({ idleLock }: { idleLock: boolean }) {
	const floating = useFloating();
	const [recording, setRecording] = useState<FloatingShortcut | null>(null);
	const [hint, setHint] = useState("");
	const [error, setError] = useState("");
	if (!floating) return null;

	async function update(input: Partial<FloatingPreferences>) {
		setError("");
		try {
			await window.myLocalCam.floating.update(input);
		} catch {
			setError("Não foi possível salvar. Tente novamente.");
		}
	}

	function record(name: FloatingShortcut, event: React.KeyboardEvent) {
		if (event.key === "Tab") return;
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "Escape") {
			setRecording(null);
			return;
		}
		if (event.repeat || /^(Control|Alt|AltGraph|Shift|Meta)$/.test(event.key)) return;
		const shortcut = shortcutFromKey(event.nativeEvent);
		if (!shortcut) {
			setHint("Use Ctrl ou Alt com uma tecla F, ou dois modificadores com outra tecla.");
			return;
		}
		if (actions.some((other) => other.name !== name && floating?.[other.name] === shortcut)) {
			setHint("Esse atalho já é usado na outra ação.");
			return;
		}
		setRecording(null);
		void update({ [name]: shortcut });
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">Câmera flutuante</h2>
				<p className="mt-1 text-xs leading-relaxed text-zinc-500">
					Uma câmera no canto da tela, por cima do jogo ou programa em uso. Funciona com jogos em
					janela sem bordas.
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">Ativar câmera flutuante</div>
						<p className="mt-0.5 text-xs text-zinc-500">
							Os atalhos funcionam em qualquer programa enquanto o MyLocalCam estiver aberto.
						</p>
					</div>
					<Toggle
						checked={floating.enabled}
						label="Ativar câmera flutuante"
						onChange={(enabled) => void update({ enabled })}
					/>
				</div>

				{floating.enabled && (
					<>
						{actions.map(({ name, label }) => (
							<div key={name} className="flex items-center justify-between gap-4">
								<div>
									<div className="text-sm font-medium text-zinc-100">{label}</div>
									<p aria-live="polite" className="mt-0.5 text-xs text-zinc-500">
										{recording === name ? (
											hint || "Pressione o novo atalho. Esc cancela."
										) : floating.unavailable.includes(name) ? (
											<span className="text-red-400">
												Em uso por outro programa. Escolha outro atalho.
											</span>
										) : (
											"Clique no atalho para trocar."
										)}
									</p>
								</div>
								<button
									type="button"
									aria-label={`${label}: ${formatShortcut(floating[name])}. Trocar atalho`}
									className="settings-secondary shrink-0 font-mono"
									onClick={() => {
										setHint("");
										setRecording(name);
									}}
									onBlur={() => setRecording(null)}
									onKeyDown={(event) => {
										if (recording === name) record(name, event);
									}}
								>
									{recording === name ? "Aguardando…" : formatShortcut(floating[name])}
								</button>
							</div>
						))}

						<div className="flex items-center justify-between gap-4">
							<div>
								<label htmlFor="floating-quality" className="text-sm font-medium text-zinc-100">
									Qualidade
								</label>
								<p className="mt-0.5 text-xs text-zinc-500">SD pesa menos durante o jogo.</p>
							</div>
							<select
								id="floating-quality"
								className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
								value={floating.quality}
								onChange={(event) =>
									void update({ quality: event.target.value as FloatingPreferences["quality"] })
								}
							>
								<option value="low">SD</option>
								<option value="high">HD</option>
							</select>
						</div>

						<div className="flex items-center justify-between gap-4">
							<div className="text-sm font-medium text-zinc-100">Som da câmera</div>
							<Toggle
								checked={floating.audio}
								label="Som da câmera"
								onChange={(audio) => void update({ audio })}
							/>
						</div>

						<div className="flex items-center justify-between gap-4">
							<div>
								<div className="text-sm font-medium text-zinc-100">Posição e tamanho</div>
								<p className="mt-0.5 text-xs text-zinc-500">
									Fora do ajuste, os cliques passam direto para o programa de trás.
								</p>
							</div>
							<button
								type="button"
								className="settings-secondary shrink-0"
								onClick={() =>
									void window.myLocalCam.floating
										.adjust(!floating.adjusting)
										.catch(() => setError("Não foi possível abrir a câmera flutuante."))
								}
							>
								{floating.adjusting ? "Concluir ajuste" : "Ajustar"}
							</button>
						</div>

						{idleLock && (
							<p className="text-xs text-zinc-500">
								O bloqueio por inatividade também esconde a câmera flutuante. Jogar só com controle
								pode não contar como atividade.
							</p>
						)}
					</>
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
