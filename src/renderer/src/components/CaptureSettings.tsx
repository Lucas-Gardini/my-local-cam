import { t } from "@shared/i18n";
import type { AppPreferences, HideFromCapture, UpdatePreferencesInput } from "@shared/settings.types";
import { useState } from "react";
import { Toggle } from "./Toggle";
import { Scope } from "./Scope";

const windows: { key: keyof HideFromCapture; label: string; hint: string }[] = [
	{ key: "main", label: t("Ocultar a janela principal"), hint: t("Vale também para as janelas nos outros monitores.") },
	{ key: "floating", label: t("Ocultar a câmera flutuante"), hint: t("Só você a vê por cima do jogo ou da chamada.") },
];

export function CaptureSettings({
	preferences,
	update,
}: {
	preferences: AppPreferences;
	update: (input: UpdatePreferencesInput) => Promise<void>;
}) {
	const [failed, setFailed] = useState(false);
	if (!preferences.captureHideable) return null;
	const { hideFromCapture } = preferences;
	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Compartilhamento de tela")}</h2>
				<Scope />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Deixa as câmeras fora de chamadas, transmissões e capturas de tela.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				{windows.map(({ key, label, hint }) => (
					<div key={key} className="flex items-center justify-between gap-4">
						<div>
							<div className="text-sm font-medium text-zinc-100">{label}</div>
							<p className="mt-0.5 text-xs text-zinc-400">{hint}</p>
						</div>
						<Toggle
							checked={hideFromCapture[key]}
							label={label}
							onChange={(on) => {
								setFailed(false);
								update({ hideFromCapture: { ...hideFromCapture, [key]: on } }).catch(() => setFailed(true));
							}}
						/>
					</div>
				))}
				<p className="text-xs leading-relaxed text-zinc-400">
					{t("O app pede isso ao sistema, mas não é uma garantia: algum programa pode ignorar, e uma foto do monitor continua possível. Em programas de acesso remoto, o app também pode sumir da tela.")}
				</p>
				{failed && (
					<p role="alert" className="text-xs text-red-400">
						{t("Não foi possível salvar. Tente novamente.")}
					</p>
				)}
			</div>
		</section>
	);
}
