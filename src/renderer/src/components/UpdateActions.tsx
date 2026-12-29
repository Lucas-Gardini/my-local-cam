import { t } from "@shared/i18n";
import type { UpdateState } from "@shared/settings.types";
import { useState } from "react";

const quietly = (action: Promise<unknown>) => void action.catch(() => {});

/** Downloading and installing are separate clicks: installing closes the cameras. */
export function UpdateActions({ updates }: { updates: UpdateState }) {
	const { install } = updates;
	const [closing, setClosing] = useState(false);
	const page = (main: boolean) => (
		<button
			type="button"
			className={main ? "settings-primary" : "settings-secondary"}
			onClick={() => quietly(window.myLocalCam.updates.open())}
		>
			{t("Ver no GitHub")}
		</button>
	);
	if (install.state === "unavailable") return page(true);
	if (install.state === "downloading")
		return (
			<>
				<span role="progressbar" aria-label={t("Baixando a versão nova")} aria-valuenow={Math.round(install.progress * 100)} className="self-center font-mono tabular-nums">
					{t("Baixando…")} {Math.round(install.progress * 100)}%
				</span>
				<button type="button" className="settings-secondary" onClick={() => quietly(window.myLocalCam.updates.cancel())}>
					{t("Cancelar")}
				</button>
			</>
		);
	if (install.state === "ready")
		return (
			<button
				type="button"
				className="settings-primary"
				disabled={closing}
				onClick={() => {
					setClosing(true);
					void window.myLocalCam.updates.install().catch(() => setClosing(false));
				}}
			>
				{closing ? t("Fechando…") : t("Reiniciar e instalar")}
			</button>
		);
	return (
		<>
			{page(false)}
			<button type="button" className="settings-primary" onClick={() => quietly(window.myLocalCam.updates.download())}>
				{install.state === "failed" ? t("Tentar de novo") : t("Baixar e instalar")}
			</button>
		</>
	);
}

/** What the user should know about the installation now. */
export function installNote({ install }: UpdateState): string | null {
	if (install.state === "failed") return install.message;
	if (install.state === "ready") return t("Baixada e conferida. O app fecha as câmeras por um instante e reabre na versão nova.");
	return null;
}
