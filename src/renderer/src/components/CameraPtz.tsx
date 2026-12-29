import { t } from "@shared/i18n";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cameraMove, type Orientation } from "@shared/orientation";
import type { PtzCapabilities, PtzMove, PtzPositions as Positions } from "@shared/camera.types";
import { bindPtz, type Direction, isPtzKey, keysMove, SPEEDS, stickMove, VECTORS } from "../lib/ptz";
import { keyboardBusy } from "../lib/viewerKeys";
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
	left: t("Esquerda"),
	up: t("Cima"),
	down: t("Baixo"),
	right: t("Direita"),
	in: t("Aproximar"),
	out: t("Afastar"),
};

const SPEED_KEY = "ptzSpeed";
/** With more than one open, the keyboard and the gamepad move the last. */
const opened: string[] = [];

export function CameraPtz({
	id,
	orientation,
	onOpenChange,
}: {
	id: string;
	orientation: Orientation;
	onOpenChange: (open: boolean) => void;
}) {
	const [caps, setCaps] = useState<PtzCapabilities>();
	const [saved, setSaved] = useState<Positions | null>(null);
	const [choosing, setChoosing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const ptz = useRef<ReturnType<typeof bindPtz>>();
	const { rotation, mirrored } = orientation;
	const [speed, setSpeed] = useState(() => {
		const saved = Number(localStorage.getItem(SPEED_KEY) ?? 1);
		return SPEEDS[saved] ? saved : 1;
	});
	useLayoutEffect(() => {
		const control = bindPtz(
			window,
			(move) => window.myLocalCam.cameras.ptz(id, move && cameraMove(move, { rotation, mirrored })),
			() => setError(t("Falha no comando PTZ.")),
		);
		ptz.current = control;
		return () => control.dispose();
	}, [id, rotation, mirrored]);

	/** Only what this camera can do. */
	const drive = useRef<(move: PtzMove | null) => void>(() => {});
	drive.current = (move) => {
		const { value } = SPEEDS[speed];
		const zoom = caps?.zoom ? (move?.zoom ?? 0) * value : 0;
		const turn = caps?.panTilt && !zoom ? value : 0;
		const next = { x: (move?.x ?? 0) * turn, y: (move?.y ?? 0) * turn, zoom };
		if (next.x || next.y || next.zoom) ptz.current?.move(next);
		else ptz.current?.stop();
	};

	const ready = !!caps;
	const me = useId();
	useEffect(() => {
		if (!ready) return;
		opened.push(me);
		const mine = () => opened.at(-1) === me;
		const pressed = new Set<string>();
		let stick: PtzMove | null = null;
		function press(event: KeyboardEvent) {
			if (!isPtzKey(event.key) || !mine() || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || keyboardBusy()) return;
			// Before the arrows that change the camera on screen.
			event.preventDefault();
			if (event.repeat || pressed.has(event.key)) return;
			pressed.add(event.key);
			drive.current(keysMove(pressed));
		}
		function release(event: KeyboardEvent) {
			if (pressed.delete(event.key)) drive.current(keysMove(pressed));
		}
		const forget = () => pressed.clear();
		window.addEventListener("keydown", press, true);
		window.addEventListener("keyup", release, true);
		window.addEventListener("blur", forget);
		const pads = window.setInterval(() => {
			// In another window, the gamepad belongs to the game.
			const active = mine() && document.hasFocus() && !document.querySelector("dialog[open]");
			const move = active
				? (navigator.getGamepads().map((pad) => pad && stickMove(pad)).find(Boolean) ?? null)
				: null;
			if (move) drive.current(move);
			else if (stick) drive.current(null);
			stick = move;
		}, 100);
		return () => {
			opened.splice(opened.indexOf(me), 1);
			window.removeEventListener("keydown", press, true);
			window.removeEventListener("keyup", release, true);
			window.removeEventListener("blur", forget);
			window.clearInterval(pads);
			ptz.current?.stop();
		};
	}, [ready, me]);

	function changeSpeed() {
		const next = (speed + 1) % SPEEDS.length;
		localStorage.setItem(SPEED_KEY, String(next));
		setSpeed(next);
	}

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
			} else setError(t("PTZ indisponível."));
		} catch {
			setError(t("Falha ao consultar PTZ."));
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<button
				type="button"
				className="rounded-md border border-white/20 bg-black/50 px-1.5 py-0.5 font-mono text-xs font-semibold text-zinc-100 backdrop-blur-sm transition-colors hover:border-white/50 hover:bg-black/75"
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
										drive.current(VECTORS[key]);
									}}
									onKeyDown={(event) => {
										if (
											!event.repeat &&
											(event.key === " " || event.key === "Enter")
										)
											drive.current(VECTORS[key]);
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
					{caps && (
						<button
							type="button"
							title={t("Velocidade do movimento")}
							aria-label={t("Velocidade: {0}. Trocar", SPEEDS[speed].label)}
							className="h-7 rounded bg-zinc-700 px-2 hover:bg-zinc-600"
							onClick={changeSpeed}
						>
							{SPEEDS[speed].label}
						</button>
					)}
					{caps && saved && (
						<button
							type="button"
							aria-expanded={choosing}
							className="h-7 rounded bg-zinc-700 px-2 hover:bg-zinc-600"
							onClick={() => setChoosing(!choosing)}
						>
							{t("Posições")}
						</button>
					)}
					{caps?.unconfirmed && !error && (
						<span className="self-center px-1 text-zinc-300">{t("Nem toda câmera XMEye gira.")}</span>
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
