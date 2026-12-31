import type { FailureReason } from "@shared/streamFailure";

export const FAILURES: Record<FailureReason, string> = {
	authentication: "a câmera recusou a senha",
	timeout: "a câmera parou de responder",
	unavailable: "câmera indisponível",
	"unsupported-codec": "formato de vídeo não aceito",
	unknown: "falha desconhecida",
};
