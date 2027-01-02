import { t } from "@shared/i18n";
import type { ServerState } from "@shared/server.types";
import { isNewer } from "@shared/versions";
import { useState } from "react";
import { useOutside } from "../stores/outsideStore";
import { isBehind, upgradeFailures, upgrading } from "./ServerVersion";

/** Machine-local, and only while nothing newer comes out. */
const DISMISSED = "packages-dismissed";

/** The server and the VPS have no screen of their own to say that they were left behind. */
export function PackagesNotice({ server, onOpenSettings }: { server: ServerState; onOpenSettings: () => void }) {
	const [outside] = useOutside(server.link === "connected");
	const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED));
	const { version, newest, upgrade } = server;
	const progress = upgrade?.progress;
	const failure = progress?.state === "failed" ? progress : null;
	const home = isBehind(server);
	const there = outside?.link ? outside.version : undefined;
	const away = there !== undefined && (there === null || isNewer(newest, there));
	// A failure after the notice was closed is news again.
	const key = `${newest}${failure ? ` ${failure.reason}` : ""}`;
	if ((!home && !away) || upgrading(server) || dismissed === key) return null;
	const text = failure
		? upgradeFailures[failure.reason]
		: home && away
			? t("O servidor de gravação e a VPS estão em versões antigas. A mais nova é a {0}.", newest)
			: home
				? t("O servidor usa a versão {0}. A mais nova é a {1}.", version ?? "", newest)
				: t("A VPS está em uma versão antiga. A mais nova é a {0}.", newest);
	return (
		<div
			role="status"
			aria-label={t("Versões do servidor")}
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span className="min-w-0 flex-1">{text}</span>
			<span className="flex gap-2">
				<button
					type="button"
					className="settings-secondary"
					onClick={() => {
						localStorage.setItem(DISMISSED, key);
						setDismissed(key);
					}}
				>
					{t("Agora não")}
				</button>
				<button type="button" className="settings-primary" onClick={onOpenSettings}>
					{t("Ver como atualizar")}
				</button>
			</span>
		</div>
	);
}
