import { locale, t } from "@shared/i18n";
import { type CameraFall, type CameraHistory, HISTORY_DAYS } from "@shared/history";
import type { FailureReason } from "@shared/streamFailure";
import { useEffect, useState } from "react";
import { useServer } from "../stores/serverStore";
import { formatElapsed } from "../lib/outage";
import { Scope } from "./Scope";

const reasons: Record<FailureReason, string | null> = {
	authentication: t("senha recusada"),
	timeout: t("sem resposta"),
	unavailable: t("câmera indisponível"),
	"unsupported-codec": t("formato de vídeo não aceito"),
	unknown: null,
};
const moment = (time: number) => new Date(time).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" });

function describeFall({ from, to, recovered, reason }: CameraFall) {
	const length = to === null ? t("há {0}, ainda fora", formatElapsed(Date.now() - from)) : formatElapsed(to - from);
	const end = to !== null && !recovered ? t("vídeo fechado antes de voltar") : null;
	return [length, reason && reasons[reason], end].filter(Boolean).join(" · ");
}

export function HistorySettings() {
	const server = useServer();
	const [cameras, setCameras] = useState<CameraHistory[] | null>(null);
	const [message, setMessage] = useState("");
	useEffect(() => {
		let active = true;
		const read = () =>
			void window.myLocalCam.history
				.list()
				.then((list) => active && setCameras(list))
				.catch(() => {});
		read();
		const timer = window.setInterval(read, 5000);
		return () => {
			active = false;
			window.clearInterval(timer);
		};
	}, []);

	async function clear() {
		try {
			await window.myLocalCam.history.clear();
			setCameras(await window.myLocalCam.history.list());
			setMessage(t("Histórico apagado."));
		} catch {
			setMessage(t("Não foi possível apagar o histórico."));
		}
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Histórico de quedas")}</h2>
				<Scope server />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Últimos")} {HISTORY_DAYS}{" "}
					{server
						? t("dias, guardados no servidor. Ele acompanha cada câmera enquanto grava.")
						: t("dias, só neste computador. O app só sabe de uma queda enquanto o vídeo da câmera está aberto.")}
				</p>
			</div>
			<div className="flex flex-col gap-3">
				{cameras?.length === 0 && <p className="text-xs text-zinc-400">{t("Nenhuma câmera cadastrada.")}</p>}
				{cameras?.map(({ cameraId, name, since, falls, fallCount, time }) => (
					<details key={cameraId} className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 py-3">
						<summary className="cursor-pointer text-sm text-zinc-100">
							<span className="font-medium">{name}</span>
							<span className="ml-2 text-xs text-zinc-400">
								{fallCount
									? t("{0} {1} · {2} sem sinal", fallCount, fallCount === 1 ? t("queda") : t("quedas"), formatElapsed(time.off))
									: time.on
										? t("Nenhuma queda")
										: t("Vídeo ainda não aberto")}
							</span>
						</summary>
						<dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-xs text-zinc-400">
							{(
								[
									[t("Com imagem"), time.on],
									[t("Sem sinal"), time.off],
									[t("Vídeo não aberto"), time.notOpen],
									[t("App fechado ou computador suspenso"), time.closed],
								] as const
							).map(([label, value]) => (
								<div key={label} className="contents">
									<dt>{label}</dt>
									<dd className="text-right font-mono tabular-nums text-zinc-300">{formatElapsed(value)}</dd>
								</div>
							))}
						</dl>
						<p className="mt-2 text-xs text-zinc-400">{t("Desde")} {moment(since)}</p>
						{falls.length > 0 && (
							<ul className="mt-3 flex max-h-56 flex-col gap-1.5 overflow-y-auto border-t border-zinc-800 pt-3 text-xs">
								{falls.map((fall) => (
									<li key={fall.from} className="flex flex-wrap justify-between gap-x-4">
										<span className="font-mono tabular-nums text-zinc-300">{moment(fall.from)}</span>
										<span className="text-zinc-400">{describeFall(fall)}</span>
									</li>
								))}
							</ul>
						)}
						{fallCount > falls.length && (
							<p className="mt-2 text-xs text-zinc-400">{t("Aparecem as")} {falls.length} {t("mais recentes.")}</p>
						)}
					</details>
				))}
				<div className="flex items-center gap-3">
					<button type="button" className="settings-secondary" onClick={() => void clear()}>
						{t("Apagar histórico")}
					</button>
					{message && (
						<span role="status" className="text-xs text-zinc-400">
							{message}
						</span>
					)}
				</div>
			</div>
		</section>
	);
}
