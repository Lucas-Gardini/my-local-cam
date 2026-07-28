// src/renderer/src/components/LockScreen.tsx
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
		<div className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
			<div className="drag-region flex h-11 shrink-0 items-center justify-end pr-1.5">
				<WindowControls />
			</div>

			<div className="flex flex-1 flex-col items-center justify-center gap-4">
				<Lock className="h-8 w-8 text-zinc-500" />
				<form onSubmit={handleSubmit} className="flex flex-col items-center gap-2">
					<input
						autoFocus
						type="password"
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						placeholder="Senha"
						className="w-56 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-center text-sm text-zinc-100"
					/>
					<button
						type="submit"
						disabled={checking || !password}
						className="w-56 rounded-md bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-900 disabled:opacity-40"
					>
						{checking ? "Verificando…" : "Desbloquear"}
					</button>
					{error && <p className="text-xs text-red-400">{error}</p>}
				</form>
			</div>
		</div>
	);
}
