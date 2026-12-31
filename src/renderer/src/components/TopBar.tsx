import { locale, t } from "@shared/i18n";
import { useEffect, useState } from "react";
import {
	Camera,
	Check,
	Columns3,
	Copy,
	LayoutGrid,
	Lock,
	Maximize,
	Minus,
	PanelLeft,
	Pencil,
	Square,
	X,
} from "lucide-react";
import type { CameraLayout } from "@shared/layout.types";
import type { LinkState, ServerState } from "@shared/server.types";
import type { LayoutPreset } from "../lib/layoutPresets";
import { LayoutSelector } from "./LayoutSelector";
import type { AppPage } from "./Sidebar";

interface TopBarProps {
	tools?: React.ReactNode;
	auxiliary?: boolean;
	/** The grid went to SD by itself, so the change doesn't look like a camera problem. */
	lightened?: boolean;
	activePage: AppPage;
	server: ServerState | null;
	onOpenSettings?: () => void;
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	activePreset: LayoutPreset | null;
	onSelectLayout: (id: string) => void;
	onCreateLayout?: (name: string) => Promise<void>;
	onSelectPreset?: (preset: LayoutPreset) => void;
	onToggleEditing: () => void;
	onToggleFullscreen: () => void;
	/** Present while cameras are on screen. */
	onPhotographAll?: () => void;
	/** Absent without an unlock password. */
	onLock?: () => void;
}

function LiveClock() {
	const [now, setNow] = useState(() => new Date());

	useEffect(() => {
		const timer = window.setInterval(() => setNow(new Date()), 1000);
		return () => window.clearInterval(timer);
	}, []);

	const date = now.toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" });
	const hours = String(now.getHours()).padStart(2, "0");
	const minutes = String(now.getMinutes()).padStart(2, "0");
	const seconds = String(now.getSeconds()).padStart(2, "0");

	return (
		<span className="hidden select-none font-mono text-xs tabular-nums tracking-wider text-zinc-400 sm:inline">
			{date} · {hours}:{minutes}:{seconds}
		</span>
	);
}

export function WindowControls() {
	const [maximized, setMaximized] = useState(false);

	useEffect(() => {
		void window.myLocalCam.window.isMaximized().then(setMaximized);
		return window.myLocalCam.window.onMaximizedChange(setMaximized);
	}, []);

	return (
		<div className="no-drag flex items-center">
			<button
				type="button"
				onClick={() => void window.myLocalCam.window.minimize()}
				title={t("Minimizar")}
				className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
			>
				<Minus className="h-3.5 w-3.5" />
			</button>
			<button
				type="button"
				onClick={() => void window.myLocalCam.window.toggleMaximize()}
				title={maximized ? t("Restaurar") : t("Maximizar")}
				className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
			>
				{maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
			</button>
			<button
				type="button"
				onClick={() => void window.myLocalCam.window.close()}
				title={t("Fechar")}
				className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-red-600 hover:text-white"
			>
				<X className="h-3.5 w-3.5" />
			</button>
		</div>
	);
}

const presets: Array<{ id: LayoutPreset; label: string; Icon: typeof PanelLeft }> = [
	{ id: "focus", label: t("Foco"), Icon: PanelLeft },
	{ id: "grid", label: t("Grade"), Icon: LayoutGrid },
	{ id: "strip", label: t("Tira"), Icon: Columns3 },
];

const linkColors: Record<LinkState, string> = {
	connecting: "bg-amber-400",
	connected: "bg-emerald-600",
	lost: "bg-red-500",
	refused: "bg-red-500",
	"update-app": "bg-amber-400",
	"update-server": "bg-amber-400",
};

/** Where the cameras are, so nobody sets up the wrong place. Without a server there is no doubt. */
function CameraPlace({ server, onOpen }: { server: ServerState; onOpen?: () => void }) {
	const { paired, active, link } = server;
	if (!paired) return null;
	const text = active ? t("Servidor: {0}", paired.name) : t("Este computador");
	const lost = active && link !== "connected";
	return (
		<button
			type="button"
			disabled={!onOpen}
			onClick={onOpen}
			title={active ? t("As câmeras na tela são as do servidor") : t("As câmeras na tela são as deste computador")}
			className="flex min-w-0 max-w-[11rem] items-center gap-1.5 rounded-full border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 transition-colors enabled:hover:border-zinc-500"
		>
			<span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${active && link ? linkColors[link] : "bg-zinc-500"}`} />
			<span className="truncate">{text}</span>
			{lost && <span className="sr-only">{t("sem conexão")}</span>}
		</button>
	);
}

export function TopBar({
	tools,
	auxiliary,
	lightened,
	activePage,
	server,
	onOpenSettings,
	layouts,
	selectedLayoutId,
	activePreset,
	onSelectLayout,
	onCreateLayout,
	onSelectPreset,
	onToggleEditing,
	onToggleFullscreen,
	onPhotographAll,
	onLock,
}: TopBarProps) {
	const isCanvas = activePage === "viewer" || activePage === "editor";
	const editing = activePage === "editor";

	return (
		<header
			className={`drag-region flex shrink-0 items-center justify-between border-b border-zinc-800/90 bg-zinc-950 pl-3 pr-1.5 ${
				isCanvas ? "h-12" : "h-10"
			}`}
			onDoubleClick={() => void window.myLocalCam.window.toggleMaximize()}
		>
			<div className="no-drag flex items-center gap-2.5">
				{isCanvas ? (
					<>
						<LayoutSelector
							layouts={layouts}
							selectedId={selectedLayoutId}
							onSelect={onSelectLayout}
							onCreateLayout={!auxiliary ? onCreateLayout : undefined}
						/>
						{!auxiliary && onSelectPreset && (
							<div
								role="group"
								aria-label={t("Composição rápida")}
								className="flex items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-900/90 p-0.5"
							>
								{presets.map(({ id, label, Icon }) => {
									const active = activePreset === id;
									return (
										<button
											key={id}
											type="button"
											title={label}
											aria-label={label}
											aria-pressed={active}
											onClick={() => onSelectPreset(id)}
											className={`rounded-lg p-1.5 transition-colors ${
												active
													? "bg-white text-zinc-950"
													: "text-zinc-400 hover:text-zinc-100"
											}`}
										>
											<Icon className="h-3.5 w-3.5" />
										</button>
									);
								})}
							</div>
						)}
					</>
				) : (
					<span className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-zinc-400">
						MyLocalCam
					</span>
				)}
				{server && <CameraPlace server={server} onOpen={onOpenSettings} />}
			</div>

			<div className="no-drag flex items-center gap-2">
				{lightened && (
					<span
						role="status"
						title={t("Outro programa está usando muito a placa de vídeo. A qualidade volta sozinha depois.")}
						className="whitespace-nowrap rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400"
					>
						{t("SD automático")}
					</span>
				)}
				<LiveClock />
				{onPhotographAll && (
					<button
						type="button"
						onClick={onPhotographAll}
						title={t("Fotografar todas")}
						className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
					>
						<Camera className="h-3.5 w-3.5" />
					</button>
				)}
				{tools}
				<button
					type="button"
					onClick={onToggleFullscreen}
					title={t("Tela cheia (F11)")}
					className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
				>
					<Maximize className="h-3.5 w-3.5" />
				</button>
				{onLock && (
					<button
						type="button"
						onClick={onLock}
						title={t("Bloquear agora (Ctrl+Shift+L)")}
						className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
					>
						<Lock className="h-3.5 w-3.5" />
					</button>
				)}

				{!auxiliary && isCanvas && (
					<button
						type="button"
						onClick={onToggleEditing}
						title={t("Editar layout")}
						aria-current={editing ? "page" : undefined}
						className={
							editing
								? "flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-zinc-500"
								: "flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
						}
					>
						{editing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
						{editing ? t("Concluir") : t("Editar layout")}
					</button>
				)}

				<div className="mx-0.5 h-5 w-px bg-zinc-800/90" />

				<WindowControls />
			</div>
		</header>
	);
}
