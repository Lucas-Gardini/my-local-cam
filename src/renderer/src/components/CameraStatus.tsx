import type { PlayerState } from "../lib/player";

const labels = {
	idle: "Suspensa",
	connecting: "Conectando…",
	online: "Ao vivo",
	reconnecting: "Reconectando",
	offline: "Câmera indisponível",
	stalled: "Vídeo parado",
};
export function CameraStatus({ status, attempts }: Pick<PlayerState, "status" | "attempts">) {
	const color =
		status === "online"
			? "bg-emerald-400"
			: status === "offline" || status === "stalled"
				? "bg-red-500"
				: "bg-amber-400";
	return (
		<span className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs text-zinc-200 backdrop-blur">
			<span className={`h-1.5 w-1.5 rounded-full ${color}`} />
			{labels[status]}
			{attempts > 0 && ` (${attempts})`}
		</span>
	);
}
