import { t } from "@shared/i18n";
import logo from "../assets/logo.png";
import type { SignalCount } from "../lib/cameraSignal";
import { Cctv, Eye, LayoutGrid, SlidersHorizontal } from "lucide-react";

export type AppPage = "viewer" | "cameras" | "editor" | "settings";

interface SidebarProps {
	activePage: AppPage;
	auxiliary: boolean;
	count: SignalCount;
	onNavigate: (page: AppPage) => void;
	/** Other devices watching through the remote access. */
	remoteWatchers: number;
}

export function Sidebar({
	activePage,
	auxiliary,
	count: { online: onlineCount, unverified, total: totalCount },
	onNavigate,
	remoteWatchers,
}: SidebarProps) {
	const viewerActive = activePage === "viewer" || activePage === "editor";
	const barCount = Math.min(Math.max(totalCount, 0), 8);

	function itemClasses() {
		return "group flex w-full flex-col items-center gap-1.5 rounded-xl py-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40";
	}

	function iconBoxClasses(active: boolean) {
		return `flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
			active
				? "bg-white text-zinc-950 shadow-sm"
				: "text-zinc-400 group-hover:bg-zinc-900 group-hover:text-zinc-100"
		}`;
	}

	function labelClasses(active: boolean) {
		return `font-mono text-xs font-medium uppercase whitespace-nowrap tracking-[0.02em] transition-colors ${
			active ? "text-zinc-100" : "text-zinc-400 group-hover:text-zinc-300"
		}`;
	}

	return (
		<aside className="flex w-[72px] shrink-0 select-none flex-col items-center border-r border-zinc-800/90 bg-zinc-950 pb-4 pt-3">
			<button
				type="button"
				onClick={() => onNavigate("viewer")}
				title={t("MyLocalCam — Ao vivo")}
				aria-label={viewerActive ? "MyLocalCam" : t("Voltar para as câmeras")}
				className="no-drag mb-5 h-12 w-12 rounded-xl transition-transform hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:scale-[0.98]"
			>
				<img src={logo} alt="" draggable={false} className="h-full w-full" />
			</button>

			<nav aria-label={t("Navegação principal")} className="flex w-full flex-col items-center gap-3 px-2">
				<button
					type="button"
					onClick={() => onNavigate("viewer")}
					title={t("Ao vivo")}
					aria-current={viewerActive ? "page" : undefined}
					className={itemClasses()}
				>
					<span className={iconBoxClasses(viewerActive)}>
						<LayoutGrid className="h-[18px] w-[18px]" strokeWidth={viewerActive ? 2.2 : 1.7} />
					</span>
					<span className={labelClasses(viewerActive)}>{t("Ao vivo")}</span>
				</button>

				{!auxiliary && (
					<>
						<button
							type="button"
							onClick={() => onNavigate("cameras")}
							title={t("Câmeras")}
							aria-current={activePage === "cameras" ? "page" : undefined}
							className={itemClasses()}
						>
							<span className={iconBoxClasses(activePage === "cameras")}>
								<Cctv
									className="h-[18px] w-[18px]"
									strokeWidth={activePage === "cameras" ? 2.2 : 1.7}
								/>
							</span>
							<span className={labelClasses(activePage === "cameras")}>{t("Câmeras")}</span>
						</button>

						<button
							type="button"
							onClick={() => onNavigate("settings")}
							title={t("Configurações")}
							aria-current={activePage === "settings" ? "page" : undefined}
							className={itemClasses()}
						>
							<span className={iconBoxClasses(activePage === "settings")}>
								<SlidersHorizontal
									className="h-[18px] w-[18px]"
									strokeWidth={activePage === "settings" ? 2.2 : 1.7}
								/>
							</span>
							<span className={labelClasses(activePage === "settings")}>{t("Ajustes")}</span>
						</button>
					</>
				)}
			</nav>

			{remoteWatchers > 0 && (
				<div
					role="status"
					title={t("Outros aparelhos assistindo agora")}
					className="mt-auto flex w-full flex-col items-center gap-1 px-1 text-center text-xs leading-tight text-zinc-100"
				>
					<Eye className="h-4 w-4" aria-hidden />
					{remoteWatchers === 1 ? t("1 aparelho assistindo") : t("{0} aparelhos assistindo", remoteWatchers)}
				</div>
			)}

			<div
				className={`${remoteWatchers > 0 ? "" : "mt-auto"} flex flex-col items-center gap-1.5 pt-4`}
				title={t("{0} de {1} câmera(s) ao vivo{2}", onlineCount, totalCount, unverified ? t(" · {0} não verificada(s)", unverified) : "")}
			>
				{barCount > 0 && (
					<div className="flex items-end gap-[3px]">
						{Array.from({ length: barCount }, (_, i) => {
							const active = i < onlineCount;
							return (
								<span
									key={i}
									className={`h-3.5 w-[3px] rounded-full transition-colors ${
										active ? "sidebar-bar-active bg-zinc-100" : "sidebar-bar-inactive bg-zinc-800"
									}`}
								/>
							);
						})}
					</div>
				)}
				<span className="font-mono text-xs tabular-nums text-zinc-400">
					{totalCount > 0 && unverified === totalCount ? "–" : onlineCount}/{totalCount}
				</span>
			</div>
		</aside>
	);
}
