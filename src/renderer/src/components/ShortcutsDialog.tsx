import { X } from "lucide-react";
import { useEffect, useRef } from "react";

const groups: { title: string; keys: [string, string][] }[] = [
	{
		title: "Ao vivo",
		keys: [
			["1 a 9", "Amplia a câmera daquela posição"],
			["← →", "Câmera anterior ou próxima, com uma ampliada"],
			["Ctrl + 1 a 9", "Troca de layout"],
			["Esc", "Volta para a grade"],
		],
	},
	{
		title: "Câmera em foco",
		keys: [
			["M", "Liga ou desliga o som"],
			["S", "Salva uma imagem PNG"],
			["G", "Grava um trecho, ou termina, com a câmera ampliada"],
			["+ − 0", "Aproxima, afasta ou volta ao normal"],
			["Shift + ← ↑ ↓ →", "Move a imagem aproximada"],
		],
	},
	{
		title: "Com o PTZ aberto",
		keys: [
			["← ↑ ↓ →", "Gira a câmera enquanto estiver apertada"],
			["Page Up / Down", "Aproxima ou afasta, nas câmeras com zoom"],
			["Controle", "Analógico esquerdo gira, gatilhos dão zoom"],
		],
	},
	{
		title: "Editor de layout, com a câmera em foco",
		keys: [
			["← ↑ ↓ →", "Move a câmera na grade"],
			["Shift + ← ↑ ↓ →", "Muda o tamanho"],
		],
	},
	{
		title: "Lista de câmeras",
		keys: [["Alt + ↑ ↓", "Muda a ordem da câmera em foco"]],
	},
	{
		title: "Aplicativo",
		keys: [
			["F11", "Tela cheia"],
			["Ctrl + Shift + L", "Bloqueia agora, com uma senha definida"],
			["?", "Mostra esta lista"],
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
					Atalhos do teclado
				</h2>
				<button
					type="button"
					title="Fechar"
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
