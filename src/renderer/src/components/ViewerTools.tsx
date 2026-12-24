import { useState, useEffect, useRef } from "react";
import { Activity } from "lucide-react";
import { getPlayerDiagnostics, retryOffline } from "../lib/player";
import type { CameraLayout } from "@shared/layout.types";

const labels = {
	online: "Online",
	offline: "Offline",
	connecting: "Conectando",
	reconnecting: "Reconectando",
	stalled: "Parado",
	idle: "Suspenso",
};
function usage(cpu: number | null, bytes: number | null) {
	return cpu === null || bytes === null
		? "Indisponível"
		: cpu.toFixed(1) + "% CPU · " + Math.round(bytes / 1048576) + " MB";
}
export function ViewerTools({
	layouts,
	selected,
	select,
	paused,
	auxiliary,
}: {
	layouts: CameraLayout[];
	selected?: string;
	select: (id: string) => Promise<void>;
	paused: boolean;
	auxiliary: boolean;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [visible, show] = useState(false);
	const [seconds, setSeconds] = useState(0);
	const [skip, setSkip] = useState<string[]>([]);
	const [message, setMessage] = useState("");
	const [players, setPlayers] = useState(getPlayerDiagnostics);
	const [bridge, setBridge] = useState("");
	const [detail, setDetail] = useState("");
	const [metrics, setMetrics] = useState<Awaited<ReturnType<typeof window.myLocalCam.session.metrics>>>();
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
		async function refresh() {
			setPlayers(getPlayerDiagnostics());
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
				if (active) setMessage("Métricas indisponíveis.");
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
			setMessage("Operação indisponível.");
		}
	}
	return (
		<>
			<button
				className="flex items-center gap-1 rounded p-2 text-xs text-zinc-300 hover:bg-zinc-800"
				title="Diagnóstico e rotação"
				onClick={() => {
					dialog.current?.showModal();
					show(true);
				}}
			>
				<Activity size={16} />
				{seconds ? seconds + "s" : ""}
			</button>
			<dialog
				ref={dialog}
				onClose={() => show(false)}
				className="w-[540px] rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-sm text-zinc-100 backdrop:bg-black/60"
			>
				<div className="flex justify-between">
					<h2 className="text-base font-semibold">Diagnóstico local</h2>
					<button onClick={() => dialog.current?.close()}>Fechar</button>
				</div>
				<div className="my-4 grid gap-2 rounded-lg bg-zinc-950 p-3 text-xs">
					<div>
						Aplicativo · {metrics ? usage(metrics.appCpu, metrics.appMemory) : "…"} ·{" "}
						{metrics ? Math.floor(metrics.uptime / 60) : 0} min
					</div>
					<div>
						go2rtc · {bridge} · {metrics ? usage(metrics.bridgeCpu, metrics.bridgeMemory) : "…"}
					</div>
					{detail && <p role="status">{detail}</p>}
					{players.length === 0 && <div>Abra o visualizador para acompanhar os vídeos.</div>}
					{players.map((p, i) => (
						<div key={i}>
							Vídeo {i + 1} · {labels[p.status]} · {p.resolution ?? "—"}{" "}
							{p.lastFailure && " · Última falha — " + p.lastFailure}
						</div>
					))}
				</div>
				<div className="flex flex-wrap gap-3 text-xs text-blue-400">
					<button onClick={() => setMessage("Tentativas iniciadas — " + retryOffline())}>
						Reconectar offline
					</button>
					<button onClick={() => void run(() => window.myLocalCam.session.report(players))}>
						Salvar relatório
					</button>
					{bridge === "error" && (
						<button onClick={() => void run(() => window.myLocalCam.bridge.restart())}>
							Reiniciar go2rtc
						</button>
					)}
					{!auxiliary && (
						<button
							onClick={() =>
								void run(async () => "Janelas adicionais — " + (await window.myLocalCam.session.monitors()))
							}
						>
							Abrir nos outros monitores
						</button>
					)}
				</div>
				<p role="status" className="my-3 text-xs">
					{message}
				</p>
				<label className="flex justify-between border-t border-zinc-700 py-3">
					Rotação nesta janela
					<select
						value={seconds}
						className="rounded bg-zinc-800 px-2"
						onChange={(e) => setSeconds(+e.target.value)}
					>
						{[0, 5, 10, 30, 60, 120].map((n) => (
							<option key={n} value={n}>
								{n ? n + " s" : "Desligada"}
							</option>
						))}
					</select>
				</label>
				{layouts.map((l) => (
					<label key={l.id} className="mr-4 inline-flex items-center gap-2">
						<input
							type="checkbox"
							checked={!skip.includes(l.id)}
							onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== l.id) : [...skip, l.id])}
						/>
						{l.name}
					</label>
				))}
				<p className="mt-3 text-xs text-zinc-400">
					Selecione pelo menos dois layouts. A rotação pausa ao ampliar, editar ou abrir este painel.
				</p>
			</dialog>
		</>
	);
}
