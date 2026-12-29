import { t } from "@shared/i18n";
import { Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CameraQuality } from "@shared/settings.types";
import { openTalkback } from "../lib/talkback";

interface Props {
	id: string;
	baseUrl: string;
	quality: CameraQuality;
	video: HTMLVideoElement;
	className: string;
	onError(message: string): void;
	onHold(active: boolean): void;
}

type TalkAttempt = { controller: AbortController; track?: MediaStreamTrack; restore?: () => void };

const talkKey = (key: string) => key === " " || key === "Enter";

export function TalkbackButton({ id, baseUrl, quality, video, className, onError, onHold }: Props) {
	const [supported, setSupported] = useState(false);
	const [state, setState] = useState<"idle" | "opening" | "speaking">("idle");
	const attempt = useRef<TalkAttempt>();
	const end = useRef(() => {});
	end.current = () => {
		const current = attempt.current;
		if (!current) return;
		attempt.current = undefined;
		current.track?.stop();
		current.controller.abort();
		current.restore?.();
		void window.myLocalCam.talkback.microphone(false).catch(() => {});
		setState("idle");
		onHold(false);
	};

	useEffect(() => {
		setSupported(false);
		const probe = new AbortController();
		void openTalkback(baseUrl, id, quality, probe.signal, () => {}).then(() => {
			if (!probe.signal.aborted) setSupported(true);
		}).catch(() => {}).finally(() => probe.abort());

		const release = () => end.current();
		const hidden = () => {
			if (document.hidden) release();
		};
		window.addEventListener("blur", release);
		document.addEventListener("visibilitychange", hidden);
		return () => {
			probe.abort();
			release();
			window.removeEventListener("blur", release);
			document.removeEventListener("visibilitychange", hidden);
		};
	}, [baseUrl, id, quality, video]);

	async function start() {
		if (attempt.current) return;
		const current: TalkAttempt = { controller: new AbortController() };
		attempt.current = current;
		const { signal } = current.controller;
		setState("opening");
		onHold(true);
		onError("");
		try {
			const sender = await openTalkback(baseUrl, id, quality, signal, () => {
				onError(t("A conexão de áudio com a câmera foi interrompida."));
				end.current();
			});
			signal.throwIfAborted();
			await window.myLocalCam.talkback.microphone(true);
			signal.throwIfAborted();
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true },
				video: false,
			}).finally(() => {
				if (attempt.current === current)
					void window.myLocalCam.talkback.microphone(false).catch(() => {});
			});
			const [track] = stream.getAudioTracks();
			if (signal.aborted || !track) {
				stream.getTracks().forEach((item) => item.stop());
				signal.throwIfAborted();
				throw new Error(t("Microfone indisponível."));
			}
			current.track = track;
			track.addEventListener("ended", () => {
				if (attempt.current === current) end.current();
			}, { once: true });
			// Prevent feedback from the selected camera without changing the user's mute setting.
			const volume = video.volume;
			video.volume = 0;
			current.restore = () => { video.volume = volume; };
			await sender.replaceTrack(track);
			signal.throwIfAborted();
			setState("speaking");
		} catch {
			if (signal.aborted) return;
			onError(t("Não foi possível abrir o microfone ou conectar o áudio à câmera."));
			end.current();
		}
	}

	if (!supported) return null;
	const label = state === "speaking" ? t("Microfone ligado") : state === "opening" ? t("Abrindo microfone…") : t("Segure para falar");
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			className={`${className} touch-none select-none ${state === "speaking" ? "bg-red-700 text-white" : ""}`}
			onPointerDown={(event) => {
				if (event.button !== 0 || !event.isPrimary) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				void start();
			}}
			onPointerUp={() => end.current()}
			onPointerCancel={() => end.current()}
			onLostPointerCapture={() => end.current()}
			onBlur={() => end.current()}
			onKeyDown={(event) => {
				if (!talkKey(event.key)) return;
				event.preventDefault();
				event.stopPropagation();
				if (!event.repeat) void start();
			}}
			onKeyUp={(event) => {
				if (!talkKey(event.key)) return;
				event.preventDefault();
				event.stopPropagation();
				end.current();
			}}
		>
			<Mic size={14} />
			{state !== "idle" && <span className="ml-1 inline-block text-xs" role="status">{label}</span>}
		</button>
	);
}
