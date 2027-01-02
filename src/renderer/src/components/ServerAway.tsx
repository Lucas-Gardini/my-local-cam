import { t } from "@shared/i18n";
import type { LinkState, ServerState } from "@shared/server.types";
import { useEffect, useState } from "react";
import { ServerVersion, upgrading } from "./ServerVersion";

const texts: Record<Exclude<LinkState, "connected">, { title: string; help: string }> = {
	connecting: { title: t("Conectando ao servidor…"), help: t("As câmeras aparecem assim que ele responder.") },
	lost: {
		title: t("Servidor sem resposta"),
		help: t("O app tenta de novo sozinho. Se o servidor estiver ligado, ele continua gravando mesmo sem este computador."),
	},
	refused: {
		title: t("O servidor não reconhece mais este computador"),
		help: t("Gere outro código no servidor e conecte de novo em Ajustes."),
	},
	"update-app": {
		title: t("Atualize o app neste computador"),
		help: t("O servidor está em uma versão mais nova, que este app ainda não entende."),
	},
	"update-server": {
		title: t("Atualize o servidor"),
		help: t("Este app está em uma versão mais nova, que o servidor ainda não entende. O servidor continua gravando."),
	},
};

const restarting = {
	title: t("Atualizando o servidor…"),
	help: t("A gravação para por alguns segundos e volta sozinha. Se passar de 3 minutos, confira o servidor."),
};

/** Covers the cameras while the server is away. The app never goes back to this computer by itself. */
export function ServerAway({
	server,
	onOpenSettings,
}: {
	server: ServerState;
	/** Absent in the extra windows, which only follow the main one. */
	onOpenSettings?: () => void;
}) {
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const { link, paired } = server;
	const away = link === "lost" || link === "connecting";
	const [expired, setExpired] = useState(false);
	useEffect(() => {
		setExpired(false);
		if (!away) return;
		const timer = setTimeout(() => setExpired(true), 3 * 60_000);
		return () => clearTimeout(timer);
	}, [away]);
	if (!link || link === "connected") return null;
	// It restarts in the middle of the installation.
	const updating = away && !expired && upgrading(server);
	const { title, help } = updating ? restarting : texts[link];

	async function useThisComputer() {
		setBusy(true);
		setFailed(false);
		try {
			await window.myLocalCam.server.use(false);
		} catch {
			setFailed(true);
			setBusy(false);
		}
	}
	return (
		<div className="absolute inset-0 z-[58] flex flex-col items-center justify-center gap-4 bg-[#050506] px-6 text-center">
			<div role="status">
				<h1 className="text-lg font-semibold text-zinc-100">{title}</h1>
				{paired && (
					<p className="mt-1 font-mono text-xs text-zinc-400">
						{paired.name} · {paired.address}
					</p>
				)}
				<p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-zinc-400">{help}</p>
			</div>
			{onOpenSettings && link === "update-server" && (
				<div className="max-w-lg">
					<ServerVersion server={server} />
				</div>
			)}
			{onOpenSettings && (
				<div className="flex flex-wrap justify-center gap-2">
					<button type="button" className="settings-primary" onClick={onOpenSettings}>
						{t("Abrir Ajustes")}
					</button>
					<button type="button" className="settings-secondary" disabled={busy} onClick={() => void useThisComputer()}>
						{t("Usar este computador")}
					</button>
				</div>
			)}
			{failed && (
				<p role="alert" className="text-xs text-red-400">
					{t("Não foi possível trocar. Tente novamente.")}
				</p>
			)}
		</div>
	);
}
