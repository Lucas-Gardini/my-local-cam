import { t } from "@shared/i18n";
import { useCallback, useRef } from "react";
import { hasUnsaved } from "../lib/unsaved";

/** `confirm` resolves to true when nothing is lost or the user chose to lose it. */
export function useDiscardDialog() {
	const dialog = useRef<HTMLDialogElement>(null);
	const answer = useRef<((discard: boolean) => void) | null>(null);

	const confirm = useCallback(() => {
		if (!hasUnsaved()) return Promise.resolve(true);
		const element = dialog.current;
		if (!element || answer.current) return Promise.resolve(false);
		return new Promise<boolean>((resolve) => {
			answer.current = resolve;
			element.showModal();
		});
	}, []);

	function settle(discard: boolean) {
		const resolve = answer.current;
		answer.current = null;
		dialog.current?.close();
		resolve?.(discard);
	}

	const element = (
		<dialog
			ref={dialog}
			aria-labelledby="discard-title"
			// Esc. The event comes late, when the question may already be open again.
			onClose={(event) => {
				if (!event.currentTarget.open) settle(false);
			}}
			className="w-[400px] rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-100 shadow-2xl backdrop:bg-black/75"
		>
			<h2 id="discard-title" className="text-lg font-semibold tracking-tight">
				{t("Descartar as alterações?")}
			</h2>
			<p className="mt-1.5 text-zinc-400">{t("O que você digitou ainda não foi salvo.")}</p>
			<div className="mt-5 flex justify-end gap-2">
				<button type="button" className="settings-secondary" onClick={() => settle(true)}>
					{t("Descartar")}
				</button>
				<button type="button" autoFocus className="settings-primary" onClick={() => settle(false)}>
					{t("Continuar editando")}
				</button>
			</div>
		</dialog>
	);
	return { confirm, element };
}
