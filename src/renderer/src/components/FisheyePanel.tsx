import { t } from "@shared/i18n";
import { type ReactNode, useEffect, useRef } from "react";
import { ANGLES, type Lens, type Mount, type Projection } from "../lib/fisheye";
import { lensFrom } from "../lib/useFisheye";

const mounts: [Mount, string][] = [
	["ceiling", t("No teto")],
	["wall", t("Na parede")],
	["table", t("Na mesa ou no chão")],
];
const projections: [Projection, string][] = [
	["equidistant", t("Equidistante (a mais comum)")],
	["equisolid", t("Equissólida")],
	["stereographic", t("Estereográfica")],
];
const field = "w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1 text-xs text-zinc-100";
const PREVIEW = 176;

function Field({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
	return (
		<label className="block text-xs text-zinc-300">
			<span className="mb-1 flex justify-between">
				{label}
				{value && <span className="font-mono tabular-nums text-zinc-100">{value}</span>}
			</span>
			{children}
		</label>
	);
}

/** How the lens is fixed and where its circle is in the picture. */
export function FisheyePanel({ video, lens, onChange }: { video: HTMLVideoElement; lens: Lens; onChange: (lens: Lens) => void }) {
	const preview = useRef<HTMLCanvasElement>(null);
	const ratio = video.videoWidth && video.videoHeight ? video.videoHeight / video.videoWidth : 1;
	const height = Math.round(PREVIEW * Math.min(1, ratio));
	const width = Math.round(height / ratio);
	useEffect(() => {
		function draw() {
			const context = preview.current?.getContext("2d");
			if (!context) return;
			context.drawImage(video, 0, 0, width, height);
			context.strokeStyle = "#34d399";
			context.lineWidth = 2;
			context.beginPath();
			context.ellipse(lens.x * width, lens.y * height, lens.rx * width, lens.ry * height, 0, 0, Math.PI * 2);
			context.stroke();
		}
		draw();
		const timer = window.setInterval(draw, 500);
		return () => window.clearInterval(timer);
	}, [video, lens, width, height]);

	const slider = (label: string, value: number, min: number, max: number, step: number, unit: string, set: (value: number) => void) => (
		<Field label={label} value={`${Math.round(value * 10) / 10}${unit}`}>
			<input
				type="range"
				className="w-full accent-emerald-500"
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(event) => set(Number(event.target.value))}
			/>
		</Field>
	);
	const grow = (size: number) => {
		const factor = size / 100 / (lens.ry * 2);
		onChange({ ...lens, rx: Math.min(2, lens.rx * factor), ry: Math.min(2, lens.ry * factor) });
	};

	return (
		<fieldset
			data-fisheye-panel
			aria-label={t("Ajuste da lente")}
			className="pointer-events-auto absolute bottom-full right-3 z-10 mb-1 flex max-h-[70vh] w-[28rem] max-w-[calc(100%-1.5rem)] flex-wrap gap-3 overflow-y-auto rounded-lg bg-black/90 p-3 text-zinc-100"
		>
			<div className="space-y-2">
				<canvas ref={preview} width={width} height={height} role="img" aria-label={t("Imagem original, com o círculo da lente marcado")} className="rounded" />
				<button
					type="button"
					className="w-full rounded-md bg-zinc-700 px-2 py-1.5 text-xs hover:bg-zinc-600"
					onClick={() => onChange(lensFrom(video, lens))}
				>
					{t("Encontrar o círculo")}
				</button>
				<p className="max-w-[176px] text-xs leading-snug text-zinc-400">{t("A linha verde deve contornar a imagem redonda.")}</p>
			</div>
			<div className="min-w-[200px] flex-1 space-y-2">
				<Field label={t("Onde a câmera está")}>
					<select className={field} value={lens.mount} onChange={(event) => onChange({ ...lens, mount: event.target.value as Mount })}>
						{mounts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
					</select>
				</Field>
				<Field label={t("Tipo de lente")}>
					<select className={field} value={lens.projection} onChange={(event) => onChange({ ...lens, projection: event.target.value as Projection })}>
						{projections.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
					</select>
				</Field>
				{slider(t("Abertura da lente"), lens.angle, ANGLES.min, ANGLES.max, 1, "°", (angle) => onChange({ ...lens, angle }))}
				{slider(t("Centro, na horizontal"), lens.x * 100, 0, 100, 0.5, "%", (x) => onChange({ ...lens, x: x / 100 }))}
				{slider(t("Centro, na vertical"), lens.y * 100, 0, 100, 0.5, "%", (y) => onChange({ ...lens, y: y / 100 }))}
				{slider(t("Tamanho do círculo"), lens.ry * 200, 20, 300, 1, "%", grow)}
			</div>
		</fieldset>
	);
}
