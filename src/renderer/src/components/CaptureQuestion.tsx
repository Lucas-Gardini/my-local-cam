import { t } from "@shared/i18n";
import { useEffect, useRef, useState } from "react";

/** Asked once, where the system can hide windows. Nothing is hidden before the answer. */
export function CaptureQuestion({ onAnswer }: { onAnswer: (hide: boolean) => Promise<void> }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (!dialog.current?.open) dialog.current?.showModal();
	}, []);

	const answer = (hide: boolean) => void onAnswer(hide).catch(() => setFailed(true));

	return (
		<dialog
			ref={dialog}
			aria-labelledby="capture-title"
			className="w-[460px] rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-100 shadow-2xl backdrop:bg-black/75"
		>
			<h2 id="capture-title" className="text-lg font-semibold tracking-tight">
				{t("Ocultar as câmeras ao compartilhar a tela?")}
			</h2>
			<p className="mt-1.5 text-zinc-400">
				{t("Em uma chamada, transmissão ou captura de tela, as janelas do MyLocalCam podem ficar de fora. Você continua vendo tudo normalmente.")}
			</p>
			<p className="mt-2 text-zinc-400">
				{t("Quem acessa este computador por um programa de acesso remoto também pode deixar de ver o app. Dá para mudar depois em Ajustes, separado para a janela principal e a câmera flutuante.")}
			</p>
			{failed && (
				<p role="alert" className="mt-2 text-xs text-red-400">
					{t("Não foi possível salvar. Tente novamente.")}
				</p>
			)}
			<div className="mt-5 flex justify-end gap-2">
				<button type="button" autoFocus className="settings-secondary" onClick={() => answer(false)}>
					{t("Continuar mostrando")}
				</button>
				<button type="button" className="settings-primary" onClick={() => answer(true)}>
					{t("Ocultar")}
				</button>
			</div>
		</dialog>
	);
}
