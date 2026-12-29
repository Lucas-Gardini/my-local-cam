import { t } from "@shared/i18n";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, LayoutGrid, Plus } from "lucide-react";
import type { CameraLayout } from "@shared/layout.types";

interface LayoutSelectorProps {
	layouts: CameraLayout[];
	selectedId: string | null;
	onSelect: (id: string) => void;
	onCreateLayout?: (name: string) => Promise<void>;
}

export function LayoutSelector({
	layouts,
	selectedId,
	onSelect,
	onCreateLayout,
}: LayoutSelectorProps) {
	const [open, setOpen] = useState(false);
	const [creating, setCreating] = useState(false);
	const [newName, setNewName] = useState("");
	const containerRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const active = layouts.find((layout) => layout.id === selectedId) ?? layouts[0];

	useEffect(() => {
		if (!open) {
			setCreating(false);
			setNewName("");
			return;
		}
		function handleOutside(event: MouseEvent) {
			if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
		}
		function handleEscape(event: KeyboardEvent) {
			if (event.key === "Escape") {
				event.stopPropagation();
				setOpen(false);
			}
		}
		window.addEventListener("mousedown", handleOutside);
		window.addEventListener("keydown", handleEscape, true);
		return () => {
			window.removeEventListener("mousedown", handleOutside);
			window.removeEventListener("keydown", handleEscape, true);
		};
	}, [open]);

	useEffect(() => {
		if (creating) inputRef.current?.focus();
	}, [creating]);

	async function submitCreate() {
		const trimmed = newName.trim();
		if (!trimmed || !onCreateLayout) return;
		await onCreateLayout(trimmed);
		setNewName("");
		setCreating(false);
		setOpen(false);
	}

	return (
		<div ref={containerRef} className="relative">
			<button
				type="button"
				onClick={() => setOpen((current) => !current)}
				aria-haspopup="listbox"
				aria-expanded={open}
				className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-sm font-medium text-zinc-100 transition-colors hover:border-zinc-700 hover:bg-zinc-900"
			>
				<LayoutGrid className="h-3.5 w-3.5 text-zinc-400" />
				<span className="max-w-[160px] truncate">{active?.name ?? "Layout"}</span>
				{open ? (
					<ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
				) : (
					<ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
				)}
			</button>

			{open && (
				<div
					role="listbox"
					aria-label="Layouts"
					className="absolute left-0 top-full z-40 mt-2 w-60 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/95 p-1.5 shadow-2xl backdrop-blur-md"
				>
					<div className="flex flex-col gap-0.5">
						{layouts.map((layout) => {
							const selected = layout.id === selectedId;
							return (
								<button
									key={layout.id}
									type="button"
									role="option"
									aria-selected={selected}
									onClick={() => {
										onSelect(layout.id);
										setOpen(false);
									}}
									className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors ${
										selected
											? "bg-zinc-900 font-medium text-zinc-100"
											: "text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-100"
									}`}
								>
									<span className="truncate">{layout.name}</span>
									<span className="ml-2 flex shrink-0 items-center gap-2">
										{selected ? (
											<Check className="h-3.5 w-3.5 text-zinc-100" />
										) : (
											<span className="font-mono text-xs tabular-nums text-zinc-400">
												{layout.tiles.length}
											</span>
										)}
									</span>
								</button>
							);
						})}
					</div>

					{onCreateLayout && (
						<>
							<div className="my-1.5 border-t border-zinc-800/90" />
							{creating ? (
								<form
									onSubmit={(event) => {
										event.preventDefault();
										void submitCreate();
									}}
									className="flex items-center gap-1.5 px-1.5 pb-1"
								>
									<input
										ref={inputRef}
										type="text"
										value={newName}
										onChange={(event) => setNewName(event.target.value)}
										placeholder={t("Nome do layout")}
										className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
									/>
									<button
										type="submit"
										disabled={!newName.trim()}
										className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-950 disabled:opacity-40"
									>
										{t("Criar")}
									</button>
								</form>
							) : (
								<button
									type="button"
									onClick={() => setCreating(true)}
									className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-zinc-400 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100"
								>
									<Plus className="h-3.5 w-3.5" />
									{t("Novo layout")}
								</button>
							)}
						</>
					)}
				</div>
			)}
		</div>
	);
}
