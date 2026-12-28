import { type FormEvent, useState } from "react";
import type { PtzPositions as Positions } from "@shared/camera.types";

const button = "rounded bg-zinc-700 px-2 py-1 hover:bg-zinc-600 disabled:opacity-50";

/** The places are kept by the camera itself. */
export function PtzPositions({
	id,
	saved,
	onSaved,
	onError,
	beforeMove,
}: {
	id: string;
	saved: Positions;
	onSaved: (saved: Positions) => void;
	onError: (message: string) => void;
	beforeMove: () => void;
}) {
	const [name, setName] = useState("");
	const [replacing, setReplacing] = useState(false);
	const [busy, setBusy] = useState(false);

	async function run(action: () => Promise<void>, failure: string) {
		setBusy(true);
		onError("");
		try {
			await action();
		} catch {
			onError(failure);
		} finally {
			setBusy(false);
		}
	}
	function goTo(token: string | null) {
		beforeMove();
		void run(() => window.myLocalCam.cameras.ptzGoTo(id, token), "A câmera não foi até a posição.");
	}
	function save(replace: boolean) {
		void run(async () => {
			const { state, current } = await window.myLocalCam.cameras.ptzSavePosition(id, name, replace);
			onSaved(current);
			setReplacing(state === "exists");
			if (state === "saved") setName("");
		}, "A câmera não salvou. Se estiver sem espaço, substitua uma posição.");
	}

	return (
		<div className="flex w-full min-w-0 flex-col gap-1">
			<div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
				{saved.home && (
					<button type="button" disabled={busy} className={button} onClick={() => goTo(null)}>
						Posição inicial
					</button>
				)}
				{saved.positions.map((position) => (
					<button
						type="button"
						key={position.token}
						disabled={busy}
						title={position.name}
						className={`${button} max-w-40 truncate`}
						onClick={() => goTo(position.token)}
					>
						{position.name}
					</button>
				))}
				{!saved.positions.length && <span className="px-1 py-1 text-zinc-300">Nenhuma posição salva.</span>}
			</div>
			{replacing ? (
				<div role="alert" className="flex flex-wrap items-center gap-1">
					<span className="min-w-0 break-words px-1">Já existe “{name.trim()}”. Trocar pela posição atual?</span>
					<button type="button" disabled={busy} className={button} onClick={() => save(true)}>
						Substituir
					</button>
					<button type="button" disabled={busy} className={button} onClick={() => setReplacing(false)}>
						Cancelar
					</button>
				</div>
			) : (
				<form
					className="flex gap-1"
					onSubmit={(event: FormEvent) => {
						event.preventDefault();
						save(false);
					}}
				>
					<input
						aria-label="Nome da posição"
						placeholder="Nome da posição atual"
						maxLength={64}
						value={name}
						onChange={(event) => setName(event.target.value)}
						className="min-w-0 flex-1 rounded border border-zinc-600 bg-black/60 px-2 py-1 text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-300 focus:outline-none"
					/>
					<button type="submit" disabled={busy || !name.trim()} className={button}>
						Salvar
					</button>
				</form>
			)}
		</div>
	);
}
