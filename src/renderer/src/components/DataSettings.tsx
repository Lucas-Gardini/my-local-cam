import { type Language, t } from "@shared/i18n";
import { useState } from "react";
import { Download, Upload } from "lucide-react";
import type { AdaptiveMode, AppPreferences, UpdatePreferencesInput } from "@shared/settings.types";
import { useUnsaved } from "../lib/unsaved";
import { Toggle } from "./Toggle";
import { Scope } from "./Scope";

const adaptiveModes: { value: AdaptiveMode; label: string }[] = [
	{ value: false, label: t("Desligada") },
	{ value: "auto", label: t("Automática") },
	{ value: true, label: t("Sempre") },
];

export function DataSettings({
	preferences: p,
	update,
}: {
	preferences: AppPreferences;
	update: (input: UpdatePreferencesInput) => Promise<void>;
}) {
	// A backup from Windows can bring "auto" to a system that can't read the GPU, where it does nothing.
	const adaptive = p.adaptive === "auto" && !p.gpuReadable ? false : (p.adaptive ?? false);
	const [password, setPassword] = useState("");
	useUnsaved(!!password);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");

	async function backup(action: "import" | "export") {
		setBusy(true);
		setMessage("");
		try {
			const result = await window.myLocalCam.settings[action](password);
			setMessage(
				result.message ??
					(result.ok
						? action === "import"
							? t("Dados restaurados.")
							: t("Backup salvo.")
						: t("Operação cancelada.")),
			);
		} catch {
			setMessage(t("Não foi possível concluir a operação."));
		} finally {
			setBusy(false);
			setPassword("");
		}
	}

	return (
		<>
			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Aparência")}</h2>
					<Scope />
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("O painel usa só preto, branco e cinzas. O tema escuro é o padrão.")}
					</p>
				</div>
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">{t("Tema claro")}</div>
						<p className="mt-0.5 text-xs text-zinc-400">
							{t("Inverte o painel para fundo claro. As transmissões continuam escuras.")}
						</p>
					</div>
					<Toggle
						checked={p.theme === "light"}
						label={t("Tema claro")}
						onChange={(checked) => void update({ theme: checked ? "light" : "dark" })}
					/>
					<label className="mt-5 flex items-center justify-between gap-4">
						<span>
							<span className="block text-sm font-medium text-zinc-100">{t("Idioma")}</span>
							<span className="mt-0.5 block text-xs text-zinc-400">{t("Trocar recarrega as janelas do app.")}</span>
						</span>
						<select
							id="language"
							className="min-w-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
							value={p.language ?? ""}
							onChange={({ target }) => void update({ language: target.value ? (target.value as Language) : null })}
						>
							<option value="">{t("Igual ao do sistema")}</option>
							<option value="pt">Português</option>
							<option value="en">English</option>
						</select>
					</label>
				</div>
			</section>

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Reprodução")}</h2>
					<Scope />
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("Qualidade das transmissões exibidas nas câmeras.")}
					</p>
				</div>
				<div className="flex flex-col gap-5">
					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{t("Qualidade padrão")}</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								{t("Na grade e ao ampliar. O botão HD ou SD de cada câmera muda só ela, e só naquele layout.")}
							</p>
						</div>
						<div
							role="group"
							aria-label={t("Qualidade padrão")}
							className="flex shrink-0 items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-900/90 p-0.5"
						>
							<button
								type="button"
								aria-pressed={p.defaultQuality === "high"}
								onClick={() => void update({ defaultQuality: "high" })}
								className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
									p.defaultQuality === "high"
										? "bg-white text-zinc-950"
										: "text-zinc-400 hover:text-zinc-100"
								}`}
							>
								HD
							</button>
							<button
								type="button"
								aria-pressed={p.defaultQuality === "low"}
								onClick={() => void update({ defaultQuality: "low" })}
								className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
									p.defaultQuality === "low"
										? "bg-white text-zinc-950"
										: "text-zinc-400 hover:text-zinc-100"
								}`}
							>
								SD
							</button>
						</div>
					</div>

					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{t("SD em quadros pequenos")}</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								{t("Alivia o computador onde a diferença não aparece: quadros com menos de 480 pixels de largura. Ao ampliar, volta para a qualidade padrão.")}
							</p>
						</div>
						<Toggle
							checked={p.smallTilesInSd}
							label={t("SD em quadros pequenos")}
							onChange={(smallTilesInSd) => void update({ smallTilesInSd })}
						/>
					</div>

					<div className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{t("Qualidade adaptativa")}</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								{adaptive === "auto"
									? t("SD na grade só enquanto outro programa, como um jogo, usar muito a placa de vídeo. Depois volta sozinha.")
									: t("SD na grade e HD ao ampliar uma câmera.")}
							</p>
						</div>
						<div
							role="group"
							aria-label={t("Qualidade adaptativa")}
							className="flex shrink-0 items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-900/90 p-0.5"
						>
							{adaptiveModes
								.filter(({ value }) => value !== "auto" || p.gpuReadable)
								.map(({ value, label }) => (
									<button
										key={label}
										type="button"
										aria-pressed={adaptive === value}
										onClick={() => void update({ adaptive: value })}
										className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
											adaptive === value
												? "bg-white text-zinc-950"
												: "text-zinc-400 hover:text-zinc-100"
										}`}
									>
										{label}
									</button>
								))}
						</div>
					</div>
				</div>
			</section>

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Fotos e trechos")}</h2>
					<Scope />
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("Onde ficam as imagens e os trechos de vídeo que você salva.")}
					</p>
				</div>
				<div className="flex items-center justify-between gap-4">
					<div className="min-w-0">
						<div className="text-sm font-medium text-zinc-100">{t("Pasta das fotos e dos trechos")}</div>
						<p className="mt-0.5 break-all text-xs text-zinc-400">
							{p.photoFolder ?? t("O app pergunta onde salvar cada foto.")}
						</p>
					</div>
					<div className="flex shrink-0 gap-2">
						{p.photoFolder && (
							<button
								type="button"
								className="settings-secondary"
								onClick={() => void window.myLocalCam.photos.forgetFolder()}
							>
								{t("Perguntar sempre")}
							</button>
						)}
						<button
							type="button"
							className="settings-secondary"
							onClick={() => void window.myLocalCam.photos.chooseFolder().catch(() => {})}
						>
							{p.photoFolder ? t("Trocar pasta") : t("Escolher pasta")}
						</button>
					</div>
				</div>
			</section>

			<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Backup e restauração")}</h2>
					<Scope server />
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("Use uma senha de pelo menos 10 caracteres para proteger o arquivo. Sem senha, as credenciais ficam legíveis. Para restaurar um arquivo protegido, digite a senha antes de importar.")}
					</p>
				</div>
				<div className="flex flex-col gap-3">
					<div>
						<label
							htmlFor="backup-password"
							className="mb-1.5 block text-xs font-medium text-zinc-300"
						>
							{t("Senha do arquivo (opcional)")}
						</label>
						<input
							id="backup-password"
							className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
							placeholder={t("Mínimo de 10 caracteres")}
							type="password"
							autoComplete="off"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
						/>
					</div>
					<div className="flex flex-wrap items-center gap-2.5 pt-1">
						<button
							type="button"
							className="settings-primary flex items-center gap-1.5"
							disabled={busy}
							onClick={() => void backup("export")}
						>
							<Download className="h-3.5 w-3.5" />
							{password ? t("Exportar protegido") : t("Exportar sem senha")}
						</button>
						<button
							type="button"
							className="settings-secondary flex items-center gap-1.5"
							disabled={busy}
							onClick={() => void backup("import")}
						>
							<Upload className="h-3.5 w-3.5" />
							{t("Restaurar arquivo")}
						</button>
					</div>
					{message && (
						<span role="status" className="text-xs text-zinc-400">
							{message}
						</span>
					)}
				</div>
			</section>
		</>
	);
}
