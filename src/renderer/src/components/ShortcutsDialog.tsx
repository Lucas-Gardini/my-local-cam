import { t } from "@shared/i18n";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";

const groups: { title: string; keys: [string, string][] }[] = [
	{
		title: t("Ao vivo"),
		keys: [
			["1 a 9", t("Amplia a câmera daquela posição")],
			["← →", t("Câmera anterior ou próxima, com uma ampliada")],
			["Ctrl + 1 a 9", t("Troca de layout")],
			["Esc", t("Volta para a grade")],
		],
	},
	{
		title: t("Câmera em foco"),
		keys: [
			["M", t("Liga ou desliga o som")],
			["S", t("Salva uma imagem PNG")],
			["G", t("Grava um trecho, ou termina, com a câmera ampliada")],
			["+ − 0", t("Aproxima, afasta ou volta ao normal")],
			["Shift + ← ↑ ↓ →", t("Move a imagem aproximada")],
		],
	},
	{
		title: t("Com o PTZ aberto"),
		keys: [
			["← ↑ ↓ →", t("Gira a câmera enquanto estiver apertada")],
			["Page Up / Down", t("Aproxima ou afasta, nas câmeras com zoom")],
			[t("Controle"), t("Analógico esquerdo gira, gatilhos dão zoom")],
		],
	},
	{
		title: t("Editor de layout, com a câmera em foco"),
		keys: [
			["← ↑ ↓ →", t("Move a câmera na grade")],
			["Shift + ← ↑ ↓ →", t("Muda o tamanho")],
		],
	},
	{
		title: t("Lista de câmeras"),
		keys: [["Alt + ↑ ↓", t("Muda a ordem da câmera em foco")]],
	},
	{
		title: t("Aplicativo"),
		keys: [
			["F11", t("Tela cheia")],
			["Ctrl + Shift + L", t("Bloqueia agora, com uma senha definida")],
			["?", t("Mostra esta lista")],
		],
	},
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		if (!dialog.current?.open) dialog.current?.showModal();
	}, []);
	return (
		<dialog
			ref={dialog}
			aria-labelledby="shortcuts-title"
			onClose={onClose}
			className="w-[460px] rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-100 shadow-2xl backdrop:bg-black/75"
		>
			<div className="flex items-start justify-between">
				<h2 id="shortcuts-title" className="text-lg font-semibold tracking-tight">
					{t("Atalhos do teclado")}
				</h2>
				<button
					type="button"
					title={t("Fechar")}
					onClick={() => dialog.current?.close()}
					className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
				>
					<X className="h-4 w-4" />
				</button>
			</div>
			{groups.map(({ title, keys }) => (
				<section key={title} className="mt-4">
					<h3 className="eyebrow">{title}</h3>
					<dl className="mt-2 grid grid-cols-[130px_1fr] gap-y-1.5 text-xs">
						{keys.map(([key, label]) => (
							<div key={key} className="contents">
								<dt className="font-mono text-zinc-100">{key}</dt>
								<dd className="text-zinc-400">{label}</dd>
							</div>
						))}
					</dl>
				</section>
			))}
		</dialog>
	);
}
