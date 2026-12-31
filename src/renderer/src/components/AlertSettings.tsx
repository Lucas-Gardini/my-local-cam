import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import type { AppPreferences, OfflineAlerts, UpdatePreferencesInput } from "@shared/settings.types";
import { useEffect, useState } from "react";
import { Toggle } from "./Toggle";
import { Scope } from "./Scope";

export function AlertSettings({
	alerts,
	update,
}: {
	alerts: AppPreferences["offlineAlerts"];
	update: (input: UpdatePreferencesInput) => Promise<void>;
}) {
	const [cameras, setCameras] = useState<CameraViewModel[]>([]);
	const [error, setError] = useState(false);
	useEffect(() => {
		void window.myLocalCam.cameras.list().then(setCameras, () => {});
	}, []);
	const chosen = cameras.filter((camera) => alerts.cameraIds.includes(camera.id)).map((camera) => camera.id);

	function change(input: Partial<OfflineAlerts>) {
		setError(false);
		void update({ offlineAlerts: { ...alerts, cameraIds: chosen, ...input } }).catch(() => setError(true));
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Avisos")}</h2>
				<Scope server />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Um aviso do sistema quando uma câmera ficar fora do ar, mesmo com o app minimizado. Com o app fechado, não há aviso.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<fieldset>
					<legend className="text-sm font-medium text-zinc-100">{t("Avisar quando cair")}</legend>
					<p className="mt-0.5 text-xs text-zinc-400">
						{t("A cada 30 segundos, o app vê se a câmera responde na rede, sem abrir vídeo nem usar a senha. Uma câmera que responde mas está sem imagem não gera aviso.")}
					</p>
					<div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-300">
						{cameras.length > 1 && (
							<label className="inline-flex cursor-pointer items-center gap-2 font-medium text-zinc-100">
								<input
									type="checkbox"
									checked={chosen.length === cameras.length}
									onChange={(event) =>
										change({ cameraIds: event.target.checked ? cameras.map((camera) => camera.id) : [] })
									}
								/>
								{t("Todas")}
							</label>
						)}
						{cameras.map((camera) => (
							<label key={camera.id} className="inline-flex cursor-pointer items-center gap-2">
								<input
									type="checkbox"
									checked={chosen.includes(camera.id)}
									onChange={(event) =>
										change({
											cameraIds: event.target.checked
												? [...chosen, camera.id]
												: chosen.filter((id) => id !== camera.id),
										})
									}
								/>
								{camera.name}
								{!camera.enabled && <span className="text-zinc-400">{t("(pausada)")}</span>}
							</label>
						))}
						{!cameras.length && <span className="text-zinc-400">{t("Nenhuma câmera cadastrada.")}</span>}
					</div>
				</fieldset>

				{chosen.length > 0 && (
					<>
						<div className="flex items-center justify-between gap-4">
							<label htmlFor="alert-minutes" className="text-sm font-medium text-zinc-100">
								{t("Avisar depois de")}
							</label>
							<select
								id="alert-minutes"
								className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
								value={alerts.minutes}
								onChange={(event) => change({ minutes: Number(event.target.value) })}
							>
								{[1, 2, 5, 10, 30].map((n) => (
									<option key={n} value={n}>
										{n} {t("min sem resposta")}
									</option>
								))}
							</select>
						</div>
						<div className="flex items-center justify-between gap-4">
							<div className="text-sm font-medium text-zinc-100">{t("Avisar também quando voltar")}</div>
							<Toggle
								checked={alerts.back}
								label={t("Avisar também quando voltar")}
								onChange={(back) => change({ back })}
							/>
						</div>
					</>
				)}
				{error && (
					<p role="alert" className="text-xs text-red-400">
						{t("Não foi possível salvar os avisos.")}
					</p>
				)}
			</div>
		</section>
	);
}
