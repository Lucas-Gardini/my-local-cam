import { t } from "./i18n";
import type { FailureReason } from "./streamFailure";

/** What needs the attention of a person. Put into words by whoever shows it. */
export type RecordingWarning =
	| { kind: "disk"; name: string }
	| { kind: "disk-full"; name: string; stopped: boolean }
	| { kind: "camera"; name: string; reason: FailureReason | "no-disk" | null };

export function describeWarning(warning: RecordingWarning): string {
	const { name } = warning;
	if (warning.kind === "disk") return t("O disco {0} não está em uso: foi retirado ou falhou.", name);
	if (warning.kind === "disk-full")
		return warning.stopped
			? t("O disco {0} encheu, e nada nele pode ser apagado.", name)
			: t("O disco {0} está quase cheio, e nada nele pode ser apagado.", name);
	switch (warning.reason) {
		case "no-disk":
			return t("{0} não está gravando: nenhum disco disponível.", name);
		case "authentication":
			return t("{0} não está gravando: a câmera recusou a senha.", name);
		case "timeout":
			return t("{0} não está gravando: a câmera parou de responder.", name);
		case "unsupported-codec":
			return t("{0} não está gravando: o formato de vídeo não é aceito.", name);
		default:
			return t("{0} não está gravando.", name);
	}
}
