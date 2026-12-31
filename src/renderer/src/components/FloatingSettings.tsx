import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import {
	FLOATING_ROTATIONS,
	type FloatingPreferences,
	type FloatingShortcut,
	MAX_TOGETHER,
	MIN_OPACITY,
} from "@shared/floating.types";
import { formatShortcut, shortcutFromKey } from "@shared/shortcut";
import { useEffect, useState } from "react";
import { useFloating } from "../stores/floatingStore";
import { Toggle } from "./Toggle";
import { Scope } from "./Scope";

const actions: { name: FloatingShortcut; label: string }[] = [
	{ name: "toggleShortcut", label: t("Mostrar ou esconder") },
	{ name: "nextShortcut", label: t("Próxima câmera ou grupo") },
];

const selectStyle =
	"shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none";
const OPACITIES = Array.from({ length: (100 - MIN_OPACITY) / 10 + 1 }, (_, index) => 100 - index * 10);

export function FloatingSettings({ idleLock }: { idleLock: boolean }) {
	const floating = useFloating();
	const [recording, setRecording] = useState<FloatingShortcut | null>(null);
	const [hint, setHint] = useState("");
	const [error, setError] = useState("");
	const [cameras, setCameras] = useState<CameraViewModel[]>([]);
	useEffect(() => {
		void window.myLocalCam.cameras.list().then(setCameras, () => {});
	}, []);
	if (!floating) return null;
	const { skip, together } = floating;
	/** Without the ones that no longer exist. */
	const change = (id: string, on: boolean) =>
		cameras.filter((camera) => (camera.id === id ? !on : skip.includes(camera.id))).map((camera) => camera.id);
	const taking = cameras.filter((camera) => !skip.includes(camera.id));

	async function update(input: Partial<FloatingPreferences>) {
		setError("");
		try {
			await window.myLocalCam.floating.update(input);
		} catch {
			setError(t("Não foi possível salvar. Tente novamente."));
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
			setHint(t("Use Ctrl ou Alt com uma tecla F, ou dois modificadores com outra tecla."));
			return;
		}
		if (actions.some((other) => other.name !== name && floating?.[other.name] === shortcut)) {
			setHint(t("Esse atalho já é usado na outra ação."));
			return;
		}
		setRecording(null);
		void update({ [name]: shortcut });
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Câmera flutuante")}</h2>
				<Scope />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Câmeras no canto da tela, por cima do jogo ou programa em uso. Funciona com jogos em janela sem bordas.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">{t("Ativar câmera flutuante")}</div>
						<p className="mt-0.5 text-xs text-zinc-400">
							{t("Os atalhos funcionam em qualquer programa enquanto o MyLocalCam estiver aberto.")}
						</p>
					</div>
					<Toggle
						checked={floating.enabled}
						label={t("Ativar câmera flutuante")}
						onChange={(enabled) => void update({ enabled })}
					/>
				</div>

				{floating.enabled && (
					<>
						{actions.map(({ name, label }) => (
							<div key={name} className="flex items-center justify-between gap-4">
								<div>
									<div className="text-sm font-medium text-zinc-100">{label}</div>
									<p aria-live="polite" className="mt-0.5 text-xs text-zinc-400">
										{recording === name ? (
											hint || t("Pressione o novo atalho. Esc cancela.")
										) : floating.unavailable.includes(name) ? (
											<span className="text-red-400">
												{t("Em uso por outro programa. Escolha outro atalho.")}
											</span>
										) : (
											t("Clique no atalho para trocar.")
										)}
									</p>
								</div>
								<button
									type="button"
									aria-label={t("{0}: {1}. Trocar atalho", label, formatShortcut(floating[name]))}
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
									{recording === name ? t("Aguardando…") : formatShortcut(floating[name])}
								</button>
							</div>
						))}

						{cameras.length > 1 && (
							<fieldset>
								<legend className="text-sm font-medium text-zinc-100">{t("Câmeras que aparecem")}</legend>
								<p className="mt-0.5 text-xs text-zinc-400">{t("Uma câmera nova entra sozinha.")}</p>
								<div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-300">
									{cameras.map((camera) => (
										<label key={camera.id} className="inline-flex cursor-pointer items-center gap-2">
											<input
												type="checkbox"
												checked={!skip.includes(camera.id)}
												disabled={taking.length === 1 && taking[0].id === camera.id}
												onChange={(event) => void update({ skip: change(camera.id, event.target.checked) })}
											/>
											{camera.name}
											{!camera.enabled && <span className="text-zinc-400">{t("(pausada)")}</span>}
										</label>
									))}
								</div>
							</fieldset>
						)}

						<div className="flex items-center justify-between gap-4">
							<div>
								<label htmlFor="floating-together" className="text-sm font-medium text-zinc-100">
									{t("Câmeras juntas")}
								</label>
								<p className="mt-0.5 text-xs text-zinc-400">
									{t("Cada uma é um vídeo a mais aberto durante o jogo.")}
								</p>
							</div>
							<select
								id="floating-together"
								className={selectStyle}
								value={together}
								onChange={(event) => void update({ together: Number(event.target.value) })}
							>
								{Array.from({ length: MAX_TOGETHER }, (_, index) => (
									<option key={index} value={index + 1}>
										{index + 1}
									</option>
								))}
							</select>
						</div>

						<div className="flex items-center justify-between gap-4">
							<label htmlFor="floating-rotation" className="text-sm font-medium text-zinc-100">
								{t("Trocar sozinha")}
							</label>
							<select
								id="floating-rotation"
								className={selectStyle}
								value={floating.rotation}
								onChange={(event) => void update({ rotation: Number(event.target.value) })}
							>
								{FLOATING_ROTATIONS.map((seconds) => (
									<option key={seconds} value={seconds}>
										{!seconds ? t("Não") : seconds < 60 ? t("A cada {0} s", seconds) : t("A cada {0} min", seconds / 60)}
									</option>
								))}
							</select>
						</div>

						{floating.fadeable && (
							<div className="flex items-center justify-between gap-4">
								<label htmlFor="floating-opacity" className="text-sm font-medium text-zinc-100">
									{t("Transparência")}
								</label>
								<select
									id="floating-opacity"
									className={selectStyle}
									value={floating.opacity}
									onChange={(event) => void update({ opacity: Number(event.target.value) })}
								>
									{OPACITIES.map((opacity) => (
										<option key={opacity} value={opacity}>
											{opacity === 100 ? t("Nenhuma") : `${100 - opacity}%`}
										</option>
									))}
								</select>
							</div>
						)}

						<div className="flex items-center justify-between gap-4">
							<div>
								<label htmlFor="floating-quality" className="text-sm font-medium text-zinc-100">
									{t("Qualidade")}
								</label>
								<p className="mt-0.5 text-xs text-zinc-400">{t("SD pesa menos durante o jogo.")}</p>
							</div>
							<select
								id="floating-quality"
								className={selectStyle}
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
							<div>
								<div className="text-sm font-medium text-zinc-100">{t("Som da câmera")}</div>
								{together > 1 && (
									<p className="mt-0.5 text-xs text-zinc-400">{t("Só toca com uma câmera por vez na tela.")}</p>
								)}
							</div>
							<Toggle
								checked={floating.audio}
								label={t("Som da câmera")}
								onChange={(audio) => void update({ audio })}
							/>
						</div>

						<div className="flex items-center justify-between gap-4">
							<div>
								<div className="text-sm font-medium text-zinc-100">{t("Posição e tamanho")}</div>
								<p className="mt-0.5 text-xs text-zinc-400">
									{t("Fora do ajuste, os cliques passam direto para o programa de trás.")}
								</p>
							</div>
							<button
								type="button"
								className="settings-secondary shrink-0"
								onClick={() =>
									void window.myLocalCam.floating
										.adjust(!floating.adjusting)
										.catch(() => setError(t("Não foi possível abrir a câmera flutuante.")))
								}
							>
								{floating.adjusting ? t("Concluir ajuste") : t("Ajustar")}
							</button>
						</div>

						{idleLock && (
							<p className="text-xs text-zinc-400">
								{t("Com a câmera flutuante na tela, o app não bloqueia por inatividade.")}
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
