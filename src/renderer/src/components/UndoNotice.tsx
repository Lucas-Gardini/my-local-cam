import { t } from "@shared/i18n";
import { useCallback, useEffect, useRef, useState } from "react";

const VISIBLE = 10000;

interface Removed {
	kind: "camera" | "layout";
	id: string;
	name: string;
}
interface Entry extends Removed {
	key: number;
	/** Shown instead of the undo button. */
	message?: string;
}

/** Lives above the pages, so changing page does not take the undo away. */
export function useUndo(refresh: () => Promise<unknown>) {
	const [entries, setEntries] = useState<Entry[]>([]);
	const [busy, setBusy] = useState(false);
	const timers = useRef(new Map<number, number>());
	const lastKey = useRef(0);

	useEffect(() => {
		const pending = timers.current;
		return () => {
			for (const timer of pending.values()) window.clearTimeout(timer);
		};
	}, []);

	const drop = useCallback((key: number) => {
		window.clearTimeout(timers.current.get(key));
		timers.current.delete(key);
		setEntries((current) => current.filter((entry) => entry.key !== key));
	}, []);
	const expire = useCallback(
		(key: number) => {
			window.clearTimeout(timers.current.get(key));
			timers.current.set(
				key,
				window.setTimeout(() => drop(key), VISIBLE),
			);
		},
		[drop],
	);
	const offer = useCallback(
		(removed: Removed) => {
			const key = ++lastKey.current;
			setEntries((current) => [...current, { ...removed, key }]);
			expire(key);
		},
		[expire],
	);

	async function undo({ key, kind, id }: Entry) {
		const explain = (message: string) => {
			setEntries((current) => current.map((entry) => (entry.key === key ? { ...entry, message } : entry)));
			expire(key);
		};
		setBusy(true);
		try {
			if (kind === "camera") {
				const result = await window.myLocalCam.cameras.restore(id);
				if (result.state === "rejected") return explain(result.message);
				if (result.state === "pending") explain(t("Câmera restaurada. Sincronização de vídeo pendente."));
				else drop(key);
			} else {
				if (!(await window.myLocalCam.layouts.restore(id))) return explain(t("Não dá mais para desfazer."));
				drop(key);
			}
			await refresh();
		} catch {
			explain(t("Não foi possível desfazer."));
		} finally {
			setBusy(false);
		}
	}

	const element = (
		<div
			role="status"
			className="pointer-events-none fixed inset-x-0 top-14 z-40 flex flex-col items-center gap-2"
		>
			{entries.map((entry) => (
				<div
					key={entry.key}
					className="pointer-events-auto flex max-w-md items-center gap-4 rounded-full border border-zinc-700 bg-zinc-900 py-2 pl-5 pr-2 text-xs text-zinc-100 shadow-2xl"
				>
					<span className="min-w-0 truncate py-1.5">
						{entry.message ??
							(entry.kind === "camera"
								? t("Câmera “{0}” removida.", entry.name)
								: t("Layout “{0}” excluído.", entry.name))}
					</span>
					{!entry.message && (
						<button
							type="button"
							disabled={busy}
							onClick={() => void undo(entry)}
							className="settings-primary shrink-0"
						>
							{t("Desfazer")}
						</button>
					)}
				</div>
			))}
		</div>
	);
	return { offer, element };
}
export type OfferUndo = ReturnType<typeof useUndo>["offer"];
