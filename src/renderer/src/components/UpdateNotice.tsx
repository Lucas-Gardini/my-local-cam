import { t } from "@shared/i18n";
import { useState } from "react";
import { useUpdates } from "../stores/updateStore";
import { installNote, UpdateActions } from "./UpdateActions";

export function UpdateNotice() {
	const [updates] = useUpdates();
	const [hidden, setHidden] = useState<string | null>(null);
	if (!updates?.latest || updates.dismissed || hidden === updates.latest) return null;
	const note = installNote(updates);
	const busy = updates.install.state === "downloading";
	return (
		<div
			role="status"
			className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-200"
		>
			<span>
				MyLocalCam {updates.latest} {t("disponível. Você usa a")} {updates.version}.{note && ` ${note}`}
			</span>
			<span className="flex gap-2">
				{!busy && (
					<button
						type="button"
						className="settings-secondary"
						onClick={() => {
							setHidden(updates.latest);
							void window.myLocalCam.updates.dismiss().catch(() => {});
						}}
					>
						{t("Agora não")}
					</button>
				)}
				<UpdateActions updates={updates} />
			</span>
		</div>
	);
}
