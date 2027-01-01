import { t } from "@shared/i18n";

/** Electron puts the name of the call before the message. */
export function errorText(problem: unknown): string {
	const text = problem instanceof Error ? problem.message.replace(/^Error invoking remote method .*?: (Error: )?/, "") : "";
	return text || t("Não foi possível concluir. Tente novamente.");
}
