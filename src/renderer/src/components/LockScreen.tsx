import { type FormEvent, useState } from "react";
import { Lock } from "lucide-react";
import { WindowControls } from "./TopBar";

interface LockScreenProps {
	onUnlock: () => void;
}

export function LockScreen({ onUnlock }: LockScreenProps) {
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [checking, setChecking] = useState(false);

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		setChecking(true);
		setError(null);
		try {
			const ok = await window.myLocalCam.settings.verifyUnlockPassword(password);
			if (ok) {
				onUnlock();
				return;
			}
			setError("Senha incorreta.");
			setPassword("");
		} catch (error) {
			setError(error instanceof Error ? error.message : String(error));
		} finally {
			setChecking(false);
		}
	}

	return (
		<div className="flex h-screen flex-col bg-[#050506] text-zinc-100">
			<div className="drag-region flex h-11 shrink-0 items-center justify-end pr-1.5">
				<WindowControls />
			</div>

			<div className="flex flex-1 flex-col items-center justify-center gap-5 px-6">
				<div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-base font-bold tracking-tight text-zinc-950">
					ML
				</div>
				<div className="text-center">
					<div className="eyebrow flex items-center justify-center gap-1.5">
						<Lock className="h-3 w-3" />
						Sessão bloqueada
					</div>
					<h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-100">MyLocalCam</h1>
				</div>
				<form onSubmit={handleSubmit} className="flex w-64 flex-col gap-2.5">
					<input
						autoFocus
						type="password"
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						placeholder="Senha"
						className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-center text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
					/>
					<button
						type="submit"
						disabled={checking || !password}
						className="settings-primary w-full py-2.5"
					>
						{checking ? "Verificando…" : "Desbloquear"}
					</button>
					{error && <p className="text-center text-xs text-red-400">{error}</p>}
				</form>
			</div>
		</div>
	);
}
