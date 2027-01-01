import { t } from "@shared/i18n";
import { DAY, type RecordingSegment } from "@shared/recordings";
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX, X, ZoomIn, ZoomOut } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clock, moveDay, readClock } from "../lib/recordings";
import * as line from "../lib/timeline";

const STEPS = [-60, -10, 10, 60];
export const colors: Record<RecordingSegment["event"], string> = {
	continuous: "recorded",
	motion: "bg-amber-400",
	alarm: "bg-red-400",
};
export const recordingButton =
	"rounded-full border border-zinc-700 px-3 py-1.5 text-xs text-zinc-100 transition-colors hover:border-zinc-400 disabled:opacity-35";
const field =
	"rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 [color-scheme:dark] focus:border-zinc-400 focus:outline-none";

const zoomButton = `${recordingButton} aria-disabled:cursor-default aria-disabled:opacity-35`;

/** One day, or the part of it that has something. Times are seconds since its midnight. Use the day as its `key`. */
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
	marked?: line.Period | null;
	/** Protected periods. */
	kept?: line.Period[];
	onSeek(at: number): void;
}) {
	/** Null while it goes along with what was recorded. */
	const [chosen, setChosen] = useState<line.Period | null>(null);
	const [width, setWidth] = useState(900);
	const [pointer, setPointer] = useState<number | null>(null);
	const bar = useRef<HTMLDivElement>(null);
	const periods = useMemo(() => line.periodsOf(segments), [segments]);
	const recorded = line.fit(periods, at);
	const view = chosen ?? recorded;
	const whole = line.isWholeDay(view);
	const current = useRef(view);
	current.current = view;

	useLayoutEffect(() => {
		const node = bar.current;
		if (!node) return;
		const measure = () => setWidth(node.clientWidth || 900);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		const change = (next: line.Period) => {
			current.current = next;
			setChosen(next);
		};
		const release = line.bindGestures(node, { view: () => current.current, change });
		return () => {
			observer.disconnect();
			release();
		};
	}, []);
	const before = useRef(at);
	useEffect(() => {
		const last = before.current;
		before.current = at;
		setChosen((view) => view && line.follow(view, last, at));
	}, [at]);

	const zoom = (factor: number) => setChosen(line.zoom(view, factor, line.focusOf(view, periods, at)));
	const text = line.summary(periods);
	const style = ({ left, width }: { left: number; width: number }) => ({ left: `${left}%`, width: `${width}%` });
	const strip = (period: line.Period) => {
		const where = line.place(view, period);
		return where && style(where);
	};
	const markedStyle = marked && strip(marked);
	const under = pointer === null ? null : line.timeAt(view, pointer);
	const closest = view.to - view.from <= 600;
	const onlyWhole = whole && line.isWholeDay(recorded);
	return (
		<div>
			<div className="mb-2 flex min-h-8 items-center gap-1.5">
				<p data-summary className="mr-auto text-xs tabular-nums text-zinc-200">
					{text &&
						(text.pieces > 1
							? t("Gravado das {0} às {1}, em {2} trechos", text.from, text.to, text.pieces)
							: t("Gravado das {0} às {1}", text.from, text.to))}
				</p>
				<button type="button" title={t("Afastar")} className={zoomButton} aria-disabled={whole} onClick={() => whole || zoom(2)}>
					<ZoomOut size={14} />
				</button>
				<button type="button" title={t("Aproximar")} className={zoomButton} aria-disabled={closest} onClick={() => closest || zoom(0.5)}>
					<ZoomIn size={14} />
				</button>
				<button
					type="button"
					className={zoomButton}
					aria-disabled={onlyWhole}
					onClick={() => onlyWhole || setChosen(whole ? null : line.WHOLE_DAY)}
				>
					{whole && !onlyWhole ? t("Só o gravado") : t("Dia inteiro")}
				</button>
			</div>
			<div className="relative">
				<div
					ref={bar}
					role="slider"
					tabIndex={0}
					aria-label={t("Horário")}
					aria-valuemin={0}
					aria-valuemax={DAY}
					aria-valuenow={Math.round(at ?? 0)}
					aria-valuetext={at === null ? t("Nenhum horário") : clock(at)}
					className="relative h-9 cursor-pointer touch-pan-y overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
					onPointerMove={(event) => {
						const { left, width } = event.currentTarget.getBoundingClientRect();
						setPointer(event.pointerType === "mouse" ? Math.min(1, Math.max(0, (event.clientX - left) / width)) : null);
					}}
					onPointerLeave={() => setPointer(null)}
					onClick={(event) => {
						const { left, width } = event.currentTarget.getBoundingClientRect();
						onSeek(line.timeAt(view, (event.clientX - left) / width));
					}}
					onKeyDown={(event) => {
						const step = { ArrowLeft: -10, ArrowRight: 10, PageDown: -600, PageUp: 600 }[event.key];
						if (!step) return;
						event.preventDefault();
						onSeek((at ?? 0) + step);
					}}
				>
					{line.draw(segments, view, width).map(({ segment, ...where }) => (
						<span
							key={`${segment.event}${segment.from}`}
							data-segment={segment.event}
							className={`absolute inset-y-1.5 ${colors[segment.event]}`}
							style={style(where)}
						/>
					))}
					{kept.map((period) => {
						const where = strip(period);
						return where && <span key={`${period.from} ${period.to}`} data-kept className="absolute bottom-0 h-1.5 min-w-1 bg-emerald-400" style={where} />;
					})}
					{markedStyle && <span data-marked className="absolute top-0 h-1.5 min-w-1 bg-sky-400" style={markedStyle} />}
					{at !== null && (
						<span
							data-needle
							className="absolute inset-y-0 -ml-px w-0.5 bg-white shadow-[0_0_0_1px_black]"
							style={{ left: `${line.percent(view, at)}%` }}
						/>
					)}
				</div>
				{pointer !== null && under !== null && (
					<span
						aria-hidden
						data-pointer
						className="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-xs tabular-nums text-zinc-100"
						style={{ left: `clamp(5rem, ${pointer * 100}%, 100% - 5rem)` }}
					>
						{clock(under)}
						{!periods.some(({ from, to }) => under >= from && under <= to) && <span className="font-sans"> · {t("sem gravação")}</span>}
					</span>
				)}
			</div>
			<div aria-hidden className="relative mt-1 h-4 font-mono text-xs text-zinc-400">
				{line.ticks(view, width).map(({ at, left, label }) => (
					<span key={at} className="absolute -translate-x-1/2" style={{ left: `${left}%` }}>
						{label}
					</span>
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
