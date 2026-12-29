import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import { ChevronRight, Search } from "lucide-react";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { matchesSearch, moveItem, SEARCH_FROM } from "../lib/cameraOrder";
import { type CameraSignal, signalLabels } from "../lib/cameraSignal";

interface CameraListProps {
	cameras: CameraViewModel[];
	signals: Record<string, CameraSignal>;
	editingId: string | null;
	disabled: boolean;
	onEdit: (id: string) => void;
	onReorder: (ids: string[]) => Promise<void>;
}

/** Registered cameras. The order is the channel number, changed by dragging or with Alt and the arrows. */
export function CameraList({ cameras, signals, editingId, disabled, onEdit, onReorder }: CameraListProps) {
	const [search, setSearch] = useState("");
	const [dragged, setDragged] = useState<string | null>(null);
	const [over, setOver] = useState<string | null>(null);
	const [message, setMessage] = useState("");
	const list = useRef<HTMLUListElement>(null);
	/** Moving an item in the page takes the focus away from it. */
	const refocus = useRef<string | null>(null);
	useLayoutEffect(() => {
		if (!refocus.current) return;
		list.current?.querySelector<HTMLElement>(`[data-camera="${CSS.escape(refocus.current)}"]`)?.focus();
		refocus.current = null;
	});

	const searchable = cameras.length >= SEARCH_FROM;
	const filter = searchable ? search : "";
	const shown = cameras.filter((camera) => matchesSearch(camera.name, filter));

	function move(id: string, to: number) {
		const ids = cameras.map((camera) => camera.id);
		const next = moveItem(ids, ids.indexOf(id), to);
		if (next === ids) return;
		const name = cameras.find((camera) => camera.id === id)?.name ?? "";
		setMessage(t("{0} agora é o canal {1}.", name, to + 1));
		void onReorder(next).catch(() => setMessage(t("Não foi possível salvar a ordem.")));
	}

	function onKeyDown(event: KeyboardEvent, id: string) {
		const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
		if (!step || !event.altKey || disabled) return;
		event.preventDefault();
		refocus.current = id;
		move(id, cameras.findIndex((camera) => camera.id === id) + step);
	}

	return (
		<>
			{searchable && (
				<label className="relative block">
					<span className="sr-only">{t("Procurar câmera")}</span>
					<Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
					<input
						id="camera-search"
						type="search"
						placeholder={t("Procurar câmera")}
						value={search}
						onChange={(event) => setSearch(event.target.value)}
						className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 py-2 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
					/>
				</label>
			)}
			<ul
				ref={list}
				className="grid max-h-40 min-h-0 grid-cols-2 gap-1.5 overflow-y-auto md:grid-cols-3 lg:flex lg:max-h-none lg:flex-col"
			>
				{shown.map((camera) => {
					const index = cameras.indexOf(camera);
					const signal = signals[camera.id] ?? "unverified";
					return (
						<li
							key={camera.id}
							draggable={!disabled && cameras.length > 1}
							onDragStart={(event) => {
								event.dataTransfer.effectAllowed = "move";
								event.dataTransfer.setData("text/plain", camera.name);
								setDragged(camera.id);
							}}
							onDragOver={(event) => {
								if (!dragged) return;
								event.preventDefault();
								setOver(camera.id);
							}}
							onDrop={(event) => {
								event.preventDefault();
								if (dragged) move(dragged, index);
							}}
							onDragEnd={() => {
								setDragged(null);
								setOver(null);
							}}
							className={`shrink-0 rounded-2xl ${dragged === camera.id ? "opacity-40" : ""} ${
								dragged && over === camera.id && dragged !== camera.id ? "ring-1 ring-inset ring-zinc-300" : ""
							}`}
						>
							<button
								type="button"
								data-camera={camera.id}
								disabled={disabled}
								aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
								onClick={() => onEdit(camera.id)}
								onKeyDown={(event) => onKeyDown(event, camera.id)}
								className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2 text-left lg:py-3 transition-colors ${
									editingId === camera.id
										? "border-zinc-400 bg-zinc-900/70"
										: "border-transparent bg-transparent hover:border-zinc-800 hover:bg-zinc-900/40"
								}`}
							>
								<span
									className={`h-2 w-2 shrink-0 rounded-full ${
										signal === "online" ? "bg-zinc-100" : "border border-zinc-500"
									}`}
								/>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium text-zinc-100">{camera.name}</div>
									<div className="mt-0.5 truncate font-mono text-xs uppercase tracking-[0.12em] text-zinc-400">
										{t("Canal")} {String(index + 1).padStart(2, "0")}
										{camera.onvif ? " · ONVIF" : ""} · {signalLabels[signal]}
									</div>
								</div>
								<ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
							</button>
						</li>
					);
				})}
				{!shown.length && (
					<li className="col-span-full rounded-2xl border border-dashed border-zinc-800 px-4 py-6 text-center text-xs text-zinc-400">
						{cameras.length ? t("Nenhuma câmera com esse nome.") : t("Nenhuma câmera cadastrada ainda.")}
					</li>
				)}
			</ul>
			{cameras.length > 1 && (
				<p className="px-1 text-xs leading-relaxed text-zinc-400">
					{t("Arraste para mudar a ordem, ou use")} <span className="font-medium text-zinc-300">Alt</span> {t("com as setas.")}
				</p>
			)}
			<span role="status" className="sr-only">
				{message}
			</span>
		</>
	);
}
