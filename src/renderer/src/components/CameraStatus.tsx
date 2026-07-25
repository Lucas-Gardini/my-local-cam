import type { CameraStatus as CameraStatusType } from "@shared/camera.types";

const STATUS_LABEL: Record<CameraStatusType, string> = {
	idle: "Preparando câmera…",
	resolving: "Preparando câmera…",
	connecting: "Conectando…",
	online: "Ao vivo",
	reconnecting: "Reconectando…",
	offline: "Câmera indisponível",
	"authentication-error": "Usuário ou senha inválidos",
	"unsupported-codec": "Codec não compatível",
	"invalid-source": "Endereço inválido",
};

const STATUS_DOT_CLASS: Record<CameraStatusType, string> = {
	idle: "bg-zinc-500",
	resolving: "bg-zinc-500",
	connecting: "bg-amber-400",
	online: "bg-emerald-400",
	reconnecting: "bg-amber-400",
	offline: "bg-red-500",
	"authentication-error": "bg-red-500",
	"unsupported-codec": "bg-red-500",
	"invalid-source": "bg-red-500",
};

export function CameraStatus({ status }: { status: CameraStatusType }) {
	return (
		<span className="flex items-center gap-1.5 rounded-full bg-black/50 px-2 py-0.5 text-xs text-zinc-200 backdrop-blur">
			<span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT_CLASS[status]}`} />
			{STATUS_LABEL[status]}
		</span>
	);
}
