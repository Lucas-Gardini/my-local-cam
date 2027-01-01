import { t } from "@shared/i18n";
import { DAY, type RecordingSegment } from "@shared/recordings";
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import type { ReactNode } from "react";
import { clock, moveDay, readClock } from "../lib/recordings";

const STEPS = [-60, -10, 10, 60];
export const colors: Record<RecordingSegment["event"], string> = {
	continuous: "bg-zinc-500",
	motion: "bg-amber-400",
	alarm: "bg-red-400",
};
export const recordingButton =
	"rounded-full border border-zinc-700 px-3 py-1.5 text-xs text-zinc-100 transition-colors hover:border-zinc-400 disabled:opacity-35";
const field =
	"rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 [color-scheme:dark] focus:border-zinc-400 focus:outline-none";

type Period = { from: number; to: number };
const place = ({ from, to }: Period) => ({ left: `${(from / DAY) * 100}%`, width: `${((to - from) / DAY) * 100}%` });

/** One day. Times are seconds since its midnight. */
export function Timeline({
	segments,
	at,
	marked,
	kept = [],
	onSeek,
}: {
	segments: RecordingSegment[];
	at: number | null;
	/** The period being chosen. */
	marked?: Period | null;
	/** Protected periods. */
	kept?: Period[];
	onSeek(at: number): void;
}) {
	return (
		<div>
			<div
				role="slider"
				tabIndex={0}
				aria-label={t("Horário")}
				aria-valuemin={0}
				aria-valuemax={DAY}
				aria-valuenow={Math.round(at ?? 0)}
				aria-valuetext={at === null ? t("Nenhum horário") : clock(at)}
				className="relative h-9 cursor-pointer overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
				onClick={(event) => {
					const { left, width } = event.currentTarget.getBoundingClientRect();
					onSeek(((event.clientX - left) / width) * DAY);
				}}
				onKeyDown={(event) => {
					const step = { ArrowLeft: -10, ArrowRight: 10, PageDown: -600, PageUp: 600 }[event.key];
					if (!step) return;
					event.preventDefault();
					onSeek((at ?? 0) + step);
				}}
			>
				{segments.map((segment) => (
					<span
						key={`${segment.event}${segment.from}`}
						data-segment={segment.event}
						className={`absolute inset-y-1.5 min-w-px ${colors[segment.event]}`}
						style={place(segment)}
					/>
				))}
				{kept.map((period) => (
					<span key={`${period.from} ${period.to}`} data-kept className="absolute bottom-0 h-1.5 min-w-1 bg-emerald-400" style={place(period)} />
				))}
				{marked && <span data-marked className="absolute top-0 h-1.5 min-w-1 bg-sky-400" style={place(marked)} />}
				{at !== null && (
					<span className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_black]" style={{ left: `${(at / DAY) * 100}%` }} />
				)}
			</div>
			<div aria-hidden className="mt-1 flex justify-between font-mono text-xs text-zinc-400">
				{Array.from({ length: 13 }, (_, index) => (
					<span key={index * 2}>{String(index * 2).padStart(2, "0")}h</span>
				))}
			</div>
		</div>
	);
}

export function RecordingHeader({
	title,
	name,
	day,
	today,
	oldest,
	onDay,
	onClose,
	children,
}: {
	title: string;
	name: string;
	day: string;
	today: string;
	/** Nothing is kept before it. */
	oldest?: string | null;
	onDay(day: string): void;
	onClose(): void;
	children?: ReactNode;
}) {
	return (
		<header className="flex items-center justify-between gap-4 px-5 py-3">
			<div className="min-w-0">
				<p className="eyebrow">{title}</p>
				<h2 className="truncate text-sm font-semibold">{name}</h2>
			</div>
			<div className="flex items-center gap-1.5">
				{children}
				<button
					type="button"
					title={t("Dia anterior")}
					className={recordingButton}
					disabled={!!oldest && day <= oldest}
					onClick={() => onDay(moveDay(day, -1))}
				>
					<ChevronLeft size={14} />
				</button>
				<input
					type="date"
					id="recording-day"
					aria-label={t("Dia")}
					className={field}
					value={day}
					min={oldest ?? undefined}
					max={today}
					onChange={({ target }) => /^20\d\d-\d\d-\d\d$/.test(target.value) && onDay(target.value)}
				/>
				<button
					type="button"
					title={t("Próximo dia")}
					className={recordingButton}
					disabled={day >= today}
					onClick={() => onDay(moveDay(day, 1))}
				>
					<ChevronRight size={14} />
				</button>
				<button type="button" title={t("Voltar ao vivo")} className={`${recordingButton} ml-3 flex items-center gap-1.5`} onClick={onClose}>
					<X size={14} />
					{t("Ao vivo")}
				</button>
			</div>
		</header>
	);
}

export function RecordingControls({
	at,
	running,
	empty,
	muted,
	audio,
	onToggle,
	onGo,
	onMute,
	children,
}: {
	at: number | null;
	running: boolean;
	/** Nothing to play in this day. */
	empty: boolean;
	muted: boolean;
	audio: boolean;
	onToggle(): void;
	onGo(at: number): void;
	onMute(): void;
	children?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<button
				type="button"
				title={running ? t("Pausar") : t("Continuar")}
				disabled={at === null}
				onClick={onToggle}
				className="rounded-full bg-white p-2 text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-35"
			>
				{running ? <Pause size={15} /> : <Play size={15} />}
			</button>
			{STEPS.map((step) => (
				<button key={step} type="button" className={recordingButton} disabled={at === null} onClick={() => at !== null && onGo(at + step)}>
					{step > 0 ? "+" : "−"}
					{Math.abs(step) === 60 ? "1 min" : "10 s"}
				</button>
			))}
			<span className="min-w-20 px-2 text-center font-mono text-sm tabular-nums" data-recording-at>
				{at === null ? "--:--:--" : clock(at)}
			</span>
			<form
				className="flex items-center gap-1.5"
				onSubmit={(event) => {
					event.preventDefault();
					const wanted = readClock(String(new FormData(event.currentTarget).get("hora")));
					if (wanted !== null) onGo(wanted);
				}}
			>
				<input type="time" name="hora" id="recording-time" step={1} aria-label={t("Ir para o horário")} className={field} />
				<button type="submit" className={recordingButton} disabled={empty}>
					{t("Ir")}
				</button>
			</form>
			<button type="button" title={muted ? t("Ativar áudio") : t("Silenciar")} className={recordingButton} disabled={!audio} onClick={onMute}>
				{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
			</button>
			{children}
		</div>
	);
}
