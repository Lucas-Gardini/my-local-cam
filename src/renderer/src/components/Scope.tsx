import { t } from "@shared/i18n";
import { useServer } from "../stores/serverStore";

/** Where a group of settings is kept. Without a server, everything is of this computer. */
export function Scope({ server = false }: { server?: boolean }) {
	if (!useServer()) return null;
	return (
		<p className="mt-1.5 text-xs font-medium text-zinc-300">
			{server ? t("Vale no servidor") : t("Só neste computador")}
		</p>
	);
}
