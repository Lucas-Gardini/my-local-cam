import { t } from "@shared/i18n";
import { Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface WatchersProps {
	/** Other devices watching through the remote access. */
	devices: { id: string; name: string }[];
	/** Absent where there are no settings. */
	onOpenSettings?: () => void;
}

export function Watchers({ devices, onOpenSettings }: WatchersProps) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const nobody = !devices.length;
	useEffect(() => {
		if (nobody) setOpen(false);
	}, [nobody]);
	useEffect(() => {
		if (!open) return;
		function press(event: PointerEvent) {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		}
		function key(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			// Before the grid and the pages, where Esc also means something.
			event.preventDefault();
			event.stopImmediatePropagation();
			setOpen(false);
			button.current?.focus();
		}
		window.addEventListener("pointerdown", press, true);
		window.addEventListener("keydown", key, true);
		return () => {
			window.removeEventListener("pointerdown", press, true);
			window.removeEventListener("keydown", key, true);
		};
	}, [open]);

	const text = nobody ? "" : devices.length === 1 ? t("1 aparelho assistindo") : t("{0} aparelhos assistindo", devices.length);
	return (
		<div
			ref={root}
			className={nobody ? "" : "relative mt-auto w-full px-1"}
			onBlur={(event) => {
				if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
			}}
		>
			{/* Always there, or the first device would not be announced. */}
			<span role="status" className="sr-only">
				{text}
			</span>
			{!nobody && (
				<button
					ref={button}
					type="button"
					title={t("Ver quem está assistindo")}
					aria-label={t("{0}. Ver quais", text)}
					aria-expanded={open}
					onClick={() => setOpen(!open)}
					className="flex w-full flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-xs leading-tight text-zinc-100 transition-colors hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
				>
					<Eye className="h-4 w-4" aria-hidden />
					{text}
				</button>
			)}
			{open && !nobody && (
				<section
					aria-label={t("Aparelhos assistindo agora")}
					className="absolute bottom-0 left-full z-40 ml-2 w-60 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-left text-sm text-zinc-100 shadow-2xl"
				>
					<h2 className="eyebrow">{t("Assistindo agora")}</h2>
					<ul className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">
						{devices.map(({ id, name }) => (
							<li key={id} className="break-words">
								{name}
							</li>
						))}
					</ul>
					{onOpenSettings && (
						<button
							type="button"
							className="settings-secondary mt-3 w-full"
							onClick={() => {
								setOpen(false);
								onOpenSettings();
							}}
						>
							{t("Gerenciar em Ajustes")}
						</button>
					)}
				</section>
			)}
		</div>
	);
}
