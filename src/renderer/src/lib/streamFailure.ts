import { t } from "@shared/i18n";
import type { CameraQuality } from "@shared/settings.types";
import { classifyFailure, type FailureReason } from "@shared/streamFailure";
import type { PlayerState } from "./player";

const VIDEO_CODEC = /avc1|avc3|hvc1|hev1|av01|vp0?[89]/i;

/**
 * Follows go2rtc's answers for one connection and reports, once, why there will be no video.
 * A format that can't be opened is not always an error: with audio, go2rtc sends only the sound.
 */
export function watchNegotiation(report: (reason: FailureReason) => void) {
	const failed = new Set<string>();
	let hasVideo = false;
	let done = false;
	let snapshots = false;

	function finish(reason: FailureReason) {
		done = true;
		report(reason);
	}
	return ({ type, value }: { type: string; value: string }) => {
		if (done || hasVideo) return;
		if (type === "mse") {
			if (VIDEO_CODEC.test(value)) hasVideo = true;
			else failed.add("mse");
		} else if (type === "webrtc/answer") {
			const video = value.split(/^m=/m).find((part) => part.startsWith("video"));
			if (video && !/^video 0 |^a=inactive/m.test(video)) hasVideo = true;
			else failed.add("webrtc/offer");
		} else if (type === "error") {
			const reason = classifyFailure(value);
			if (reason !== "unsupported-codec") return finish(reason);
			const mode = value.split(":")[0];
			failed.add(mode);
			// The client asks for JPEG images when MSE fails.
			if (mode === "mse") snapshots = true;
		} else return;
		if (
			!hasVideo &&
			failed.has("mse") &&
			failed.has("webrtc/offer") &&
			(!snapshots || failed.has("mjpeg"))
		)
			finish("unsupported-codec");
	};
}

export interface FailureText {
	title: string;
	hint: string | null;
	action: "edit" | "sd" | null;
}

export function describeFailure(
	{ status, reason }: Pick<PlayerState, "status" | "reason">,
	quality: CameraQuality,
): FailureText {
	switch (reason) {
		case "authentication":
			return {
				title: t("Senha recusada"),
				hint: t("Confira o usuário e a senha. O app só tenta de novo a cada 30 minutos, para a câmera não bloquear o acesso."),
				action: "edit",
			};
		case "unsupported-codec":
			return quality === "high"
				? {
						title: t("Formato não aceito"),
						hint: t("Este computador não abre o vídeo em HD desta câmera."),
						action: "sd",
					}
				: {
						title: t("Formato não aceito"),
						hint: t("Nas configurações de vídeo da câmera, troque H.265 por H.264."),
						action: null,
					};
		case "timeout":
		case "unavailable":
			return {
				title: t("Câmera não responde"),
				hint: t("Confira se ela está ligada e conectada à rede."),
				action: null,
			};
		default:
			return {
				title: status === "stalled" ? t("Vídeo parado") : t("Sinal interrompido"),
				hint: null,
				action: null,
			};
	}
}
