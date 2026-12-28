import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cameraDirection, type Orientation } from "@shared/orientation";
import type { PtzPositions as Positions } from "@shared/camera.types";
import { bindPtz, type Direction } from "../lib/ptz";
import { PtzPositions } from "./PtzPositions";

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
	const [saved, setSaved] = useState<Positions | null>(null);
	const [choosing, setChoosing] = useState(false);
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
			setSaved(null);
			setChoosing(false);
			return;
		}
		setBusy(true);
		try {
			const result = await window.myLocalCam.cameras.ptzCapabilities(id);
			if (result.panTilt || result.zoom) {
				setCaps(result);
				// The arrows do not wait for it, and a camera without positions simply has no button.
				window.myLocalCam.cameras.ptzPositions(id).then(setSaved, () => {});
			} else setError("PTZ indisponível.");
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
				<div
					// Over the other buttons while choosing, or the list would not fit in a small tile.
					className={`absolute right-3 z-10 flex flex-wrap justify-end gap-1 rounded-lg p-1 text-xs text-zinc-100 ${
						choosing
							? "bottom-2 w-[28rem] max-w-[calc(100%-1.5rem)] bg-black/90"
							: "bottom-full mb-1 max-w-[calc(100%-1.5rem)] bg-black/75"
					}`}
				>
					{caps && saved && choosing && (
						<PtzPositions
							id={id}
							saved={saved}
							onSaved={setSaved}
							onError={setError}
							beforeMove={() => ptz.current?.stop()}
						/>
					)}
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
					{caps && saved && (
						<button
							type="button"
							aria-expanded={choosing}
							className="h-7 rounded bg-zinc-700 px-2 hover:bg-zinc-600"
							onClick={() => setChoosing(!choosing)}
						>
							Posições
						</button>
					)}
					{error && (
						<span role="alert" className="self-center px-1">
							{error}
						</span>
					)}
				</div>
			)}
		</>
	);
}
