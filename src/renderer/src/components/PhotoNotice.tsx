import { t } from "@shared/i18n";
import { useEffect, useState } from "react";
import { watchClips } from "../lib/clips";
import { watchDownloads } from "../lib/downloads";
import { onPhotos, type PhotoResult } from "../lib/photos";

const VISIBLE = 6000;

function describe({ saved, failed, message, text }: PhotoResult) {
	if (text) return text;
	if (!saved && !failed) return t("Nenhuma câmera com imagem agora.");
	const done = `${saved} ${saved === 1 ? t("foto salva") : t("fotos salvas")}.`;
	if (!failed) return done;
	return `${saved ? `${done} ${failed} ${failed === 1 ? t("falhou") : t("falharam")}. ` : ""}${message ?? t("Não foi possível salvar.")}`;
}

/** Above the expanded camera too. */
export function PhotoNotice() {
	const [result, setResult] = useState<PhotoResult | null>(null);
	useEffect(() => onPhotos((next) => setResult({ ...next })), []);
	useEffect(() => watchClips(), []);
	useEffect(() => watchDownloads(), []);
	useEffect(() => {
		if (!result) return;
		const timer = window.setTimeout(() => setResult(null), VISIBLE);
		return () => window.clearTimeout(timer);
	}, [result]);
	return (
		<div role="status" className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex justify-center px-4">
			{result && (
				<div className="pointer-events-auto flex max-w-md items-center gap-4 rounded-full border border-zinc-700 bg-zinc-900 py-2 pl-5 pr-2 text-xs text-zinc-100 shadow-2xl">
					<span className="min-w-0 py-1.5">{describe(result)}</span>
					{result.saved > 0 && (
						<button
							type="button"
							className="settings-secondary shrink-0"
							onClick={() =>
								void window.myLocalCam.photos
									.openFolder()
									.catch(() => setResult({ saved: 0, failed: 1, message: t("Não foi possível abrir a pasta.") }))
							}
						>
							{t("Abrir pasta")}
						</button>
					)}
				</div>
			)}
		</div>
	);
}
