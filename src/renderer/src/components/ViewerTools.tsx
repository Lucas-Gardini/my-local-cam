import { t } from "@shared/i18n";
import { useEffect, useRef, useState } from "react";
import { Activity, X } from "lucide-react";
import type { CameraViewModel } from "@shared/camera.types";
import type { CameraLayout } from "@shared/layout.types";
import { INTERVALS, readRotation, type Rotation, saveRotation } from "../lib/rotation";
import type { StreamStats } from "@shared/streamStats";
import { createStatsReader, describeStats } from "../lib/streamStats";
import { getPlayerDiagnostics, type PlayerState, retryOffline } from "../lib/player";

const labels: Record<PlayerState["status"], string> = {
	online: t("Ao vivo"),
	offline: t("Sem sinal"),
	connecting: t("Conectando"),
	reconnecting: t("Reconectando"),
	stalled: t("Vídeo parado"),
	idle: t("Suspenso"),
};

function usage(cpu: number | null, bytes: number | null) {
	return cpu === null || bytes === null
		? t("Indisponível")
		: `${cpu.toFixed(1)}% CPU · ${megabytes(bytes)}`;
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

export function ViewerTools({
	layouts,
	selected,
	select,
	paused,
	auxiliary,
	cameras = [],
	cameraStatuses = {},
}: {
	layouts: CameraLayout[];
	selected?: string;
	select: (id: string) => Promise<void>;
	paused: boolean;
	auxiliary: boolean;
	cameras?: CameraViewModel[];
	cameraStatuses?: Record<string, PlayerState>;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [visible, show] = useState(false);
	// The windows on the other monitors start without rotation, or they would all change together.
	const [{ seconds, skip }, setRotation] = useState<Rotation>(() =>
		auxiliary ? { seconds: 0, skip: [] } : readRotation(),
	);
	function changeRotation(change: Partial<Rotation>) {
		const next = { seconds, skip, ...change };
		setRotation(next);
		if (!auxiliary) saveRotation(next);
	}
	const [message, setMessage] = useState("");
	const [players, setPlayers] = useState(getPlayerDiagnostics);
	const [bridge, setBridge] = useState("");
	const [detail, setDetail] = useState("");
	const [stats, setStats] = useState<Record<string, StreamStats>>({});
	const [withLog, setWithLog] = useState(false);
	const [metrics, setMetrics] =
		useState<Awaited<ReturnType<typeof window.myLocalCam.session.metrics>>>();

	useEffect(() => {
		const ids = layouts.map((l) => l.id).filter((id) => !skip.includes(id));
		if (paused || visible || seconds < 1 || ids.length < 2) return;
		const timer = setTimeout(
			() => void select(ids[(ids.indexOf(selected ?? "") + 1) % ids.length]),
			seconds * 1000,
		);
		return () => clearTimeout(timer);
	}, [seconds, layouts, skip, selected, paused, visible, select]);

	useEffect(() => {
		if (!visible) return;
		let active = true;
		const readStats = createStatsReader();
		async function refresh() {
			setPlayers(getPlayerDiagnostics());
			void readStats().then((next) => active && setStats(next));
			try {
				const [status, data] = await Promise.all([
					window.myLocalCam.bridge.getStatus(),
					window.myLocalCam.session.metrics(),
				]);
				if (active) {
					setMetrics(data);
					setBridge(status.state);
					setDetail(status.message ?? "");
				}
			} catch {
				if (active) setMessage(t("Métricas indisponíveis."));
			}
		}
		void refresh();
		const timer = setInterval(refresh, 3000);
		return () => {
			active = false;
			clearInterval(timer);
		};
	}, [visible]);

	async function run(fn: () => Promise<unknown>) {
		try {
			setMessage(String((await fn()) ?? ""));
		} catch {
			setMessage(t("Operação indisponível."));
		}
	}

	const namedStatuses = cameras
		.map((camera) => ({ camera, state: cameraStatuses[camera.id] }))
		.filter((entry): entry is { camera: CameraViewModel; state: PlayerState } => !!entry.state);

	return (
		<>
			<button
				type="button"
				className="flex items-center gap-1 rounded-lg p-1.5 font-mono text-xs text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
				title={t("Diagnóstico e rotação")}
				onClick={() => {
					dialog.current?.showModal();
					show(true);
				}}
			>
				<Activity className="h-3.5 w-3.5" />
				{seconds ? `${seconds}s` : ""}
			</button>

			<dialog
				ref={dialog}
				onClose={() => show(false)}
				className="max-h-[90vh] w-[620px] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
			>
				<div className="flex items-start justify-between">
					<div>
						<div className="eyebrow">{t("Sistema")}</div>
						<h2 className="mt-0.5 text-lg font-semibold tracking-tight text-zinc-100">
							{t("Diagnóstico local")}
						</h2>
					</div>
					<button
						type="button"
						onClick={() => dialog.current?.close()}
						title={t("Fechar")}
						className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
					>
						<X className="h-4 w-4" />
					</button>
				</div>

				<div className="my-5 grid gap-2 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4 font-mono text-xs">
					<div className="flex justify-between gap-2 text-zinc-300">
						<span className="text-zinc-400">{t("Aplicativo")}</span>
						<span>
							{metrics ? usage(metrics.appCpu, metrics.appMemory.total) : "…"} ·{" "}
							{metrics ? Math.floor(metrics.uptime / 60) : 0} min
						</span>
					</div>
					{metrics && (
						<div className="grid grid-cols-4 gap-2 pb-1 text-zinc-400">
							{(
								[
									[t("Vídeo/GPU"), metrics.appMemory.video],
									[t("Interface"), metrics.appMemory.interface],
									[t("Principal"), metrics.appMemory.main],
									[t("Outros"), metrics.appMemory.other],
								] as const
							).map(([label, bytes]) => (
								<span key={label}>
									<span className="block text-zinc-400">{label}</span>
									{megabytes(bytes)}
								</span>
							))}
						</div>
					)}
					<div className="flex justify-between gap-2 text-zinc-300">
						<span className="text-zinc-400">go2rtc</span>
						<span>
							{bridge || "…"} · {metrics ? usage(metrics.bridgeCpu, metrics.bridgeMemory) : "…"}
						</span>
					</div>
					{detail && (
						<p role="status" className="text-zinc-400">
							{detail}
						</p>
					)}

					<div className="mt-2 border-t border-zinc-800 pt-2.5">
						{namedStatuses.length > 0 ? (
							<div className="grid gap-1.5">
								{namedStatuses.map(({ camera, state }) => (
									<div key={camera.id} className="flex flex-wrap items-center justify-between gap-x-2">
										<span className="flex min-w-0 items-center gap-2 text-zinc-200">
											<span
												className={`h-1.5 w-1.5 shrink-0 rounded-full ${
													state.status === "online" ? "bg-zinc-100" : "border border-zinc-500"
												}`}
											/>
											<span className="truncate">{camera.name}</span>
										</span>
										<span className="shrink-0 text-zinc-400">
											{labels[state.status]} · {state.resolution ?? "—"}
											{state.lastFailure ? ` · ${state.lastFailure}` : ""}
										</span>
										{stats[camera.id] && state.status === "online" && (
											<span className="basis-full pl-3.5 text-zinc-400">{describeStats(stats[camera.id])}</span>
										)}
									</div>
								))}
							</div>
						) : players.length === 0 ? (
							<div className="text-zinc-400">{t("Abra o visualizador para acompanhar os vídeos.")}</div>
						) : (
							players.map((p, i) => (
								<div key={i} className="text-zinc-300">
									{t("Vídeo")} {i + 1} · {labels[p.status]} · {p.resolution ?? "—"}
									{p.lastFailure && t(" · Última falha — {0}", p.lastFailure)}
								</div>
							))
						)}
					</div>
				</div>

				<div className="flex flex-wrap gap-2">
					<button
						type="button"
						className="settings-secondary"
						onClick={() => setMessage(t("Tentativas iniciadas — {0}", retryOffline()))}
					>
						{t("Reconectar offline")}
					</button>
					<button
						type="button"
						className="settings-secondary"
						onClick={() =>
							void run(() =>
								window.myLocalCam.session.report(players, {
									streams: cameras.flatMap(({ id }) => stats[id] ?? []),
									log: withLog,
								}),
							)
						}
					>
						{t("Salvar relatório")}
					</button>
					{bridge === "error" && (
						<button
							type="button"
							className="settings-primary"
							onClick={() => void run(() => window.myLocalCam.bridge.restart())}
						>
							{t("Reiniciar go2rtc")}
						</button>
					)}
					{!auxiliary && (
						<button
							type="button"
							className="settings-secondary"
							onClick={() =>
								void run(
									async () =>
										t("Janelas adicionais — {0}", await window.myLocalCam.session.monitors()),
								)
							}
						>
							{t("Abrir nos outros monitores")}
						</button>
					)}
				</div>

				<label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
					<input type="checkbox" checked={withLog} onChange={(event) => setWithLog(event.target.checked)} />
					{t("Incluir o registro de erros no relatório")}
				</label>

				{message && (
					<p role="status" className="my-3 text-xs text-zinc-400">
						{message}
					</p>
				)}

				<div className="mt-5 border-t border-zinc-800 pt-4">
					<label className="flex items-center justify-between text-sm text-zinc-200">
						{t("Rotação nesta janela")}
						<select
							value={seconds}
							className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100"
							onChange={(e) => changeRotation({ seconds: +e.target.value })}
						>
							{INTERVALS.map((n) => (
								<option key={n} value={n}>
									{n ? `${n} s` : t("Desligada")}
								</option>
							))}
						</select>
					</label>
					<div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-300">
						{layouts.map((l) => (
							<label key={l.id} className="inline-flex cursor-pointer items-center gap-2">
								<input
									type="checkbox"
									checked={!skip.includes(l.id)}
									onChange={(e) =>
										changeRotation({
											skip: e.target.checked ? skip.filter((x) => x !== l.id) : [...skip, l.id],
										})
									}
								/>
								{l.name}
							</label>
						))}
					</div>
					<p className="mt-3 text-xs text-zinc-400">
						{t("Selecione pelo menos dois layouts. A rotação pausa ao ampliar, editar ou abrir este painel.")}
					</p>
				</div>
			</dialog>
		</>
	);
}
