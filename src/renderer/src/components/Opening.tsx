import { t } from "@shared/i18n";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { warmUpVideo } from "../lib/liveVideo";
import { type OpeningSignal, openingDone, openingFit } from "../lib/opening";
import { WindowControls } from "./TopBar";

/** The same house as the logo, around a lens at 0,0. */
const HOUSE =
	"M0 134H-96Q-112 134 -112 118V6H-138Q-156 6 -143 -8L-14 -138Q0 -151 14 -138L64 -88V-118Q64 -126 72 -126H96Q104 -126 104 -118V-48L143 -8Q156 6 138 6H112V118Q112 134 96 134Z";
const LENS = 64;
const RING = 84;
/** How long the way out takes, in opening.css. */
const LEAVE = 1350;
const FADE = 300;

const point = (radius: number, degrees: number) => {
	const angle = (degrees * Math.PI) / 180;
	return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
};

/**
 * Six blades that always fit each other: each one is the wedge between two sides of the hexagon in
 * the middle, and only slides as the hexagon grows. `x` and `y` are where it goes when open.
 */
const BLADES = Array.from({ length: 6 }, (_, index) => {
	const turn = index * 60;
	const [x, y] = point(LENS * 1.2, turn);
	const [ax, ay] = point(400, turn + 60);
	const [bx, by] = point(400, turn + 120);
	return { x, y, path: `M0 0L${ax} ${ay}L${bx} ${by}Z` };
});

function segment(index: number, total: number) {
	const size = 360 / total;
	const gap = total === 1 ? 0.01 : Math.min(7, size * 0.35);
	const from = -90 + index * size + gap / 2;
	const [ax, ay] = point(RING, from);
	const [bx, by] = point(RING, from + size - gap);
	return `M${ax} ${ay}A${RING} ${RING} 0 ${size - gap > 180 ? 1 : 0} 1 ${bx} ${by}`;
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Covers the wait for the cameras, which connect underneath, and opens onto them already live. */
export function Opening({ signals, onDone }: { signals: OpeningSignal[] | null; onDone: () => void }) {
	const [drawing, setDrawing] = useState(false);
	const [leaving, setLeaving] = useState(false);
	const [fit, setFit] = useState(openingFit);
	const [start] = useState(() => performance.now());
	const latest = useRef(signals);
	latest.current = signals;

	useEffect(() => {
		// The page freezes during the preparation: until then only what the compositor moves by itself.
		void warmUpVideo().then(() => setDrawing(true));
		const resize = () => setFit(openingFit());
		window.addEventListener("resize", resize);
		return () => window.removeEventListener("resize", resize);
	}, []);

	useEffect(() => {
		if (leaving) return;
		const timer = setInterval(() => {
			if (openingDone(latest.current, performance.now() - start)) setLeaving(true);
		}, 100);
		// Before the shortcuts of the app, which is still covered.
		const skip = (event: KeyboardEvent) => {
			if (event.ctrlKey || event.altKey || event.metaKey || /^F\d+$/.test(event.key)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			setLeaving(true);
		};
		window.addEventListener("keydown", skip, true);
		return () => {
			clearInterval(timer);
			window.removeEventListener("keydown", skip, true);
		};
	}, [leaving, start]);
	useEffect(() => {
		if (!leaving) return;
		const timer = setTimeout(onDone, still() ? FADE : LEAVE);
		return () => clearTimeout(timer);
	}, [leaving, onDone]);

	const total = signals?.length ?? 0;
	const live = signals?.filter((signal) => signal === "live").length ?? 0;
	const far = Math.hypot(window.innerWidth, window.innerHeight) / 2 / (LENS * fit) + 1;

	return (
		<div
			className="opening"
			data-drawing={drawing || undefined}
			data-leaving={leaving || undefined}
			style={{ "--fit": fit, "--far": far, "--progress": total ? live / total : 0 } as CSSProperties}
			role="progressbar"
			aria-label={t("Preparando câmeras")}
			aria-valuemin={0}
			aria-valuemax={total || 1}
			aria-valuenow={live}
			onPointerDown={() => setLeaving(true)}
		>
			<div className="opening-back">
				<div className="opening-glow" />
			</div>
			<div className="opening-stage" aria-hidden>
				<div className="opening-glass">
					<div className="opening-glint" />
				</div>
				<svg viewBox="-210 -210 420 420" className="opening-art">
					<defs>
						<clipPath id="opening-lens">
							<circle r={LENS} />
						</clipPath>
						<linearGradient id="opening-blade" x1="0" y1="0" x2="1" y2="1">
							<stop offset="0" stopColor="#26262b" />
							<stop offset="1" stopColor="#0c0c0f" />
						</linearGradient>
					</defs>
					<path className="opening-halo" d={HOUSE} pathLength={1} />
					<path className="opening-house" d={HOUSE} pathLength={1} />
					<path className="opening-spark" d={HOUSE} pathLength={1} />
					<g clipPath="url(#opening-lens)">
						<g className="opening-iris">
							{BLADES.map(({ x, y, path }) => (
								<path
									key={path}
									className="opening-blade"
									d={path}
									style={{ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties}
								/>
							))}
						</g>
					</g>
					<circle className="opening-rim" r={LENS} />
					<circle className="opening-rim opening-rim-outer" r={LENS + 7} />
					<g className="opening-ring">
						{signals?.map((signal, index) => (
							<path
								// The cameras of a layout keep their order during the opening.
								// biome-ignore lint/suspicious/noArrayIndexKey: see above
								key={index}
								data-signal={signal}
								d={segment(index, total)}
								style={{ animationDelay: `${(index / total) * 500}ms` }}
							/>
						))}
					</g>
				</svg>
				<div className="opening-led" />
			</div>
			<div className="opening-text">
				<div className="opening-name">
					{[..."MyLocalCam"].map((letter, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a fixed word
						<span key={index} style={{ animationDelay: `${350 + index * 45}ms` }}>
							{letter}
						</span>
					))}
				</div>
				<div className="opening-count">{total > 0 && (total === 1 ? t("{0} de {1} câmera", live, total) : t("{0} de {1} câmeras", live, total))}</div>
			</div>
			<div
				className="drag-region absolute inset-x-0 top-0 flex h-11 items-center justify-end pr-1.5"
				onPointerDown={(event) => event.stopPropagation()}
			>
				<WindowControls />
			</div>
		</div>
	);
}
