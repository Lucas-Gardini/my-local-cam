import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cameraDirection, type Orientation } from "@shared/orientation";
import { bindPtz, type Direction } from "../lib/ptz";

const actions: Record<Direction, string> = {
	left: "←",
	up: "↑",
	down: "↓",
	right: "→",
	in: "+",
	out: "−",
};
const names: Record<Direction, string> = {
	left: "Esquerda",
	up: "Cima",
	down: "Baixo",
	right: "Direita",
	in: "Aproximar",
	out: "Afastar",
};

export function CameraPtz({
	id,
	orientation,
	onOpenChange,
}: {
	id: string;
	orientation: Orientation;
	onOpenChange: (open: boolean) => void;
}) {
	const [caps, setCaps] = useState<{ panTilt: boolean; zoom: boolean }>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const ptz = useRef<ReturnType<typeof bindPtz>>();
	const { rotation, mirrored } = orientation;
	useLayoutEffect(() => {
		const control = bindPtz(window, (action) => {
			void window.myLocalCam.cameras
				.ptz(id, cameraDirection(action, { rotation, mirrored }))
				.catch(() => setError("Falha no comando PTZ."));
		});
		ptz.current = control;
		return () => control.dispose();
	}, [id, rotation, mirrored]);

	const open = !!caps || !!error;
	useEffect(() => {
		if (!open) return;
		onOpenChange(true);
		return () => onOpenChange(false);
	}, [open, onOpenChange]);
	useEffect(() => {
		if (!error) return;
		const timer = window.setTimeout(() => setError(""), 5000);
		return () => window.clearTimeout(timer);
	}, [error]);

	async function toggle() {
		setError("");
		if (caps) {
			ptz.current?.stop();
			setCaps(undefined);
			return;
		}
		setBusy(true);
		try {
			const result = await window.myLocalCam.cameras.ptzCapabilities(id);
			if (result.panTilt || result.zoom) setCaps(result);
			else setError("PTZ indisponível.");
		} catch {
			setError("Falha ao consultar PTZ.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<button
				type="button"
				className="rounded-md border border-white/20 bg-black/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-100 backdrop-blur-sm transition-colors hover:border-white/50 hover:bg-black/75"
				disabled={busy}
				aria-expanded={!!caps}
				onClick={toggle}
			>
				{busy ? "…" : "PTZ"}
			</button>
			{open && (
				<div className="absolute bottom-full right-3 mb-1 flex flex-wrap gap-1 rounded-lg bg-black/75 p-1 text-xs text-zinc-100">
					{caps &&
						(Object.keys(actions) as Direction[])
							.filter((key) =>
								key === "in" || key === "out" ? caps.zoom : caps.panTilt,
							)
							.map((key) => (
								<button
									type="button"
									key={key}
									aria-label={names[key]}
									title={names[key]}
									className="h-7 w-7 touch-none select-none rounded bg-zinc-700 text-base active:bg-emerald-600"
									onPointerDown={(event) => {
										if (event.button !== 0 || !event.isPrimary) return;
										event.currentTarget.setPointerCapture(event.pointerId);
										ptz.current?.move(key);
									}}
									onKeyDown={(event) => {
										if (
											!event.repeat &&
											(event.key === " " || event.key === "Enter")
										)
											ptz.current?.move(key);
									}}
									onKeyUp={() => ptz.current?.stop()}
									onBlur={() => ptz.current?.stop()}
									onPointerUp={() => ptz.current?.stop()}
									onPointerCancel={() => ptz.current?.stop()}
									onLostPointerCapture={() => ptz.current?.stop()}
								>
									{actions[key]}
								</button>
							))}
					{error}
				</div>
			)}
		</>
	);
}
