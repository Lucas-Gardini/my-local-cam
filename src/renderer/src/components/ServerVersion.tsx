import { t } from "@shared/i18n";
import type { ServerState, UpgradeFailure } from "@shared/server.types";
import { isNewer, serverCommand } from "@shared/versions";
import { useState } from "react";
import { errorText } from "../lib/errorText";
import { Command } from "./Copy";

export const upgradeFailures: Record<UpgradeFailure, string> = {
	offline: t("O servidor não conseguiu baixar a versão nova. Confira a internet dele e tente de novo."),
	origin: t("O servidor não confirmou a origem da versão nova e não a instalou."),
	space: t("Falta espaço no servidor para baixar a versão nova."),
	refused: t("O servidor recusou a versão, porque ela não é mais nova que a dele."),
	install: t("A instalação falhou. O servidor continua na versão anterior."),
	reverted: t("A versão nova não funcionou, e o servidor voltou para a anterior."),
	broken: t("A instalação falhou e o servidor não voltou. Instale o pacote nele, pelo comando."),
	held: t("O administrador bloqueou a atualização deste pacote."),
	interrupted: t("A atualização do servidor foi interrompida. Nada mudou."),
	unanswered: t("O servidor não iniciou a atualização. Atualize pelo comando."),
};
const shown = ({ link }: ServerState) => link === "connected" || link === "update-server" || link === "update-app";
export const upgrading = ({ upgrade }: ServerState) => upgrade?.progress?.state === "downloading" || upgrade?.progress?.state === "installing";
/** Behind the newest version this computer knows of. */
export const isBehind = (server: ServerState) => shown(server) && !!server.version && isNewer(server.newest, server.version);

/** The version of the server, and how to update it: by a command there or, if its administrator allowed it, from here. */
export function ServerVersion({ server }: { server: ServerState }) {
	const { version, newest, upgrade } = server;
	const [asking, setAsking] = useState(false);
	const [error, setError] = useState("");
	if (!version || !shown(server)) return null;
	const progress = upgrade?.progress;
	const behind = isBehind(server);

	async function start() {
		setAsking(false);
		setError("");
		await window.myLocalCam.server.upgrade().catch((problem) => setError(errorText(problem)));
	}
	return (
		<div className="flex flex-col gap-2.5 text-xs leading-relaxed text-zinc-400">
			<p role="status">
				{progress?.state === "downloading"
					? t("O servidor está baixando e conferindo a versão {0}…", progress.version)
					: progress?.state === "installing"
						? t("O servidor está instalando a versão {0}. A gravação volta em instantes.", progress.version)
						: behind
							? t("O servidor usa a versão {0}. A mais nova é a {1}.", version, newest)
							: progress?.state === "done"
								? t("Servidor atualizado para a versão {0}.", version)
								: t("Versão do servidor: {0}", version)}
			</p>
			{progress?.state === "failed" && <p className="text-amber-300">{upgradeFailures[progress.reason]}</p>}
			{behind && !upgrading(server) && (
				<>
					{upgrade?.enabled &&
						(asking ? (
							<div className="flex flex-wrap items-center gap-2.5">
								<span className="text-zinc-300">{t("A gravação de todas as câmeras para por alguns segundos.")}</span>
								<button type="button" className="settings-primary" onClick={() => void start()}>
									{t("Atualizar agora")}
								</button>
								<button type="button" className="settings-secondary" onClick={() => setAsking(false)}>
									{t("Cancelar")}
								</button>
							</div>
						) : (
							<button type="button" className="settings-primary self-start" onClick={() => setAsking(true)}>
								{t("Atualizar servidor")}
							</button>
						))}
					<p>{upgrade?.enabled ? t("Ou rode no servidor:") : t("Para atualizar, rode no servidor:")}</p>
					<Command text={serverCommand(version, newest)} onError={setError} />
					{upgrade && !upgrade.enabled && (
						<p>
							{t("Para poder atualizar por este app, ative uma vez no servidor:")}{" "}
							<span className="select-text font-mono text-zinc-300">sudo mylocalcam-server updates on</span>
						</p>
					)}
				</>
			)}
			{error && (
				<p role="alert" className="text-red-400">
					{error}
				</p>
			)}
		</div>
	);
}
