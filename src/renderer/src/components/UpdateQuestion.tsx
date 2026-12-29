import { t } from "@shared/i18n";
import { useEffect, useRef, useState } from "react";

/** Asked once, on a new installation or after an update. Nothing is requested before the answer. */
export function UpdateQuestion({ onAnswer }: { onAnswer: (keep: boolean) => Promise<void> }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (!dialog.current?.open) dialog.current?.showModal();
	}, []);

	const answer = (keep: boolean) => void onAnswer(keep).catch(() => setFailed(true));

	return (
		<dialog
			ref={dialog}
			aria-labelledby="updates-title"
			className="w-[440px] rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-100 shadow-2xl backdrop:bg-black/75"
		>
			<h2 id="updates-title" className="text-lg font-semibold tracking-tight">
				{t("Aviso de versão nova")}
			</h2>
			<p className="mt-1.5 text-zinc-400">
				{t("Ao abrir e uma vez por dia, o MyLocalCam pergunta ao GitHub qual é a última versão e avisa se houver uma nova.")}
			</p>
			<p className="mt-2 text-zinc-400">
				{t("Nada sobre você ou suas câmeras é enviado, e nada é baixado sem o seu clique. Dá para mudar depois em Ajustes.")}
			</p>
			{failed && (
				<p role="alert" className="mt-2 text-xs text-red-400">
					{t("Não foi possível salvar. Tente novamente.")}
				</p>
			)}
			<div className="mt-5 flex justify-end gap-2">
				<button type="button" className="settings-secondary" onClick={() => answer(false)}>
					{t("Desativar")}
				</button>
				<button type="button" autoFocus className="settings-primary" onClick={() => answer(true)}>
					{t("Manter ativado")}
				</button>
			</div>
		</dialog>
	);
}
