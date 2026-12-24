import type { PlayerState } from "../lib/player";

const labels: Record<PlayerState["status"], string> = {
	idle: "Suspensa",
	connecting: "Conectando",
	online: "Ao vivo",
	reconnecting: "Reconectando",
	offline: "Sem sinal",
	stalled: "Vídeo parado",
};

export function CameraStatus({ status, attempts }: Pick<PlayerState, "status" | "attempts">) {
	const online = status === "online";
	const offline = status === "offline" || status === "stalled" || status === "idle";
	return (
		<span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
			<span
				className={`h-1.5 w-1.5 rounded-full ${
					online
						? "bg-white"
						: offline
							? "border border-zinc-400 bg-transparent"
							: "animate-pulse bg-zinc-400"
				}`}
			/>
			{labels[status]}
			{attempts > 0 && !offline && ` (${attempts})`}
		</span>
	);
}
