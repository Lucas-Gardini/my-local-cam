import { t } from "@shared/i18n";
import type { PlayerState } from "../lib/player";

type Status = PlayerState["status"];
const labels: Record<Status, string> = {
	idle: t("Suspensa"),
	connecting: t("Conectando"),
	online: t("Ao vivo"),
	reconnecting: t("Reconectando"),
	offline: t("Sem sinal"),
	stalled: t("Vídeo parado"),
};
const isDown = (status: Status) =>
	status === "offline" || status === "stalled" || status === "idle";

export function StatusDot({ status }: { status: Status }) {
	return (
		<span
			className={`h-1.5 w-1.5 shrink-0 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
				status === "online"
					? "bg-white"
					: isDown(status)
						? "border border-zinc-300 bg-transparent"
						: "animate-pulse bg-zinc-400 motion-reduce:animate-none"
			}`}
		/>
	);
}

export function CameraStatus({ status, attempts }: Pick<PlayerState, "status" | "attempts">) {
	return (
		<span className="camera-label flex shrink-0 items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-[0.14em] text-zinc-100">
			<StatusDot status={status} />
			{labels[status]}
			{attempts > 0 && !isDown(status) && ` (${attempts})`}
		</span>
	);
}
