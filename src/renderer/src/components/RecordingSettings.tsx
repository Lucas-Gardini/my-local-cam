import { locale, t } from "@shared/i18n";
import type { CameraPlace, RecordingPlaces } from "@shared/server.types";
import { useCallback, useEffect, useState } from "react";
import { errorText } from "../lib/errorText";
import { Scope } from "./Scope";
import { Toggle } from "./Toggle";

const REFRESH = 10_000;
const statuses: Record<CameraPlace["status"], string> = {
	opening: t("conectando"),
	recording: t("gravando"),
	failed: t("sem gravar"),
	refused: t("senha recusada"),
	"no-disk": t("sem disco"),
	paused: t("desativada"),
};
const size = (bytes: number) => `${(bytes / 1024 ** 3).toLocaleString(locale(), { maximumFractionDigits: bytes < 10 * 1024 ** 3 ? 1 : 0 })} GB`;
const date = (at: number) => new Date(at).toLocaleDateString(locale(), { dateStyle: "short" });

/** Where the server records each camera. Disks are added there, by command. */
export function RecordingSettings() {
	const [places, setPlaces] = useState<RecordingPlaces | null>(null);
	const [error, setError] = useState("");
	const read = useCallback(() => void window.myLocalCam.server.places().then(setPlaces).catch(() => {}), []);
	useEffect(() => {
		read();
		const timer = window.setInterval(read, REFRESH);
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "recording" || kind === "data") read();
		});
		return () => {
			window.clearInterval(timer);
			off();
		};
	}, [read]);
	if (!places) return null;

	async function change(camera: string, next: { disk?: string | null; sound?: boolean }) {
		setError("");
		try {
			await window.myLocalCam.server.setCamera(camera, next);
		} catch (problem) {
			setError(errorText(problem));
		}
		read();
	}
	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Gravação contínua")}</h2>
				<Scope server />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Quando um disco enche, o vídeo mais antigo dele dá lugar ao novo. Trechos protegidos ficam.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				{places.disks.length ? (
					<ul aria-label={t("Discos")} className="flex flex-col gap-3">
						{places.disks.map(({ name, reserve, working, free, total, used, limit }) => (
							<li key={name} className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 py-3">
								<div className="flex justify-between gap-4 text-sm text-zinc-100">
									<span className="min-w-0 truncate font-medium">{name}</span>
									{reserve && <span className="text-xs text-zinc-400">{t("Reserva: só grava se outro falhar")}</span>}
								</div>
								<p className={`mt-0.5 text-xs ${working ? "text-zinc-400" : "text-amber-300"}`}>
									{!working
										? t("Fora de uso: foi retirado ou falhou.")
										: limit !== null
											? t("{0} de gravações, até o limite de {1}", size(used), size(limit))
											: t("{0} de gravações, {1} livres de {2}", size(used), size(free), size(total))}
								</p>
							</li>
						))}
					</ul>
				) : (
					<p className="text-xs leading-relaxed text-zinc-300">
						{t("Nenhum disco ainda, e nada está sendo gravado. No servidor, rode:")}
						<span className="mt-1 block select-text font-mono">sudo mylocalcam-servidor disco adicionar /srv/mylocalcam/hd</span>
					</p>
				)}
				{!!places.cameras.length && (
					<ul aria-label={t("Gravação de cada câmera")} className="divide-y divide-zinc-800 border-y border-zinc-800">
						{places.cameras.map(({ id, name, status, disk, chosenDisk, sound, oldest }) => (
							<li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm text-zinc-100">{name}</div>
									<p className="text-xs text-zinc-400">
										{[
											status === "recording" && disk ? t("gravando em {0}", disk) : statuses[status],
											oldest !== null && t("guardado desde {0}", date(oldest)),
										]
											.filter(Boolean)
											.join(" · ")}
									</p>
								</div>
								<select
									aria-label={t("Disco de {0}", name)}
									className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-500 focus:outline-none"
									value={chosenDisk ?? ""}
									onChange={(event) => void change(id, { disk: event.target.value || null })}
								>
									<option value="">{t("Automático")}</option>
									{places.disks.map((entry) => (
										<option key={entry.name} value={entry.name}>
											{entry.name}
										</option>
									))}
								</select>
								<span className="flex items-center gap-2 text-xs text-zinc-300">
									{t("Som")}
									<Toggle checked={sound} label={t("Gravar o som de {0}", name)} onChange={(next) => void change(id, { sound: next })} />
								</span>
							</li>
						))}
					</ul>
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
