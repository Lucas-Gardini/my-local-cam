import { t } from "@shared/i18n";
import { useEffect, useState } from "react";
import { Scope } from "./Scope";

export function LogSettings() {
	const [size, setSize] = useState<number | null>(null);
	const [message, setMessage] = useState("");
	useEffect(() => {
		void window.myLocalCam.log
			.size()
			.then(setSize)
			.catch(() => {});
	}, []);

	async function run(action: () => Promise<void>, done: string) {
		try {
			await action();
			setMessage(done);
			setSize(await window.myLocalCam.log.size());
		} catch {
			setMessage(t("Não foi possível concluir a operação."));
		}
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Registro de erros")}</h2>
				<Scope />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Um arquivo pequeno neste computador, para descobrir o que deu errado. Nada é enviado.")}
				</p>
			</div>
			<div className="flex items-center justify-between gap-4">
				<div>
					<div className="text-sm font-medium text-zinc-100">
						{size ? t("{0} KB em disco", Math.max(1, Math.round(size / 1024))) : t("Nenhum erro em disco")}
					</div>
					<p className="mt-0.5 text-xs text-zinc-400">
						{t("Sem senhas, endereços nem nomes de câmeras. Para juntar ao relatório, use")}{" "}
						<strong className="font-medium text-zinc-300">{t("Diagnóstico → Salvar relatório")}</strong>.
					</p>
					{message && (
						<p role="status" className="mt-1 text-xs text-zinc-400">
							{message}
						</p>
					)}
				</div>
				<div className="flex shrink-0 gap-2">
					<button
						type="button"
						className="settings-secondary"
						onClick={() => void run(window.myLocalCam.log.openFolder, "")}
					>
						{t("Abrir pasta")}
					</button>
					<button
						type="button"
						className="settings-secondary"
						onClick={() => void run(window.myLocalCam.log.clear, t("Registro apagado."))}
					>
						{t("Apagar registro")}
					</button>
				</div>
			</div>
		</section>
	);
}
