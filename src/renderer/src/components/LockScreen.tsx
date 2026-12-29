import { t } from "@shared/i18n";
import logo from "../assets/logo.png";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { formatWait } from "@shared/waitTime";
import { WindowControls } from "./TopBar";

interface LockScreenProps {
	/** Wait left from earlier wrong passwords, even from before the app was reopened. */
	initialWaitMs: number;
	onUnlock: () => void;
}

export function LockScreen({ initialWaitMs, onUnlock }: LockScreenProps) {
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [checking, setChecking] = useState(false);
	const [waitEnd, setWaitEnd] = useState(() => performance.now() + initialWaitMs);
	const [left, setLeft] = useState(initialWaitMs);
	const field = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const update = () => {
			const ms = Math.max(waitEnd - performance.now(), 0);
			setLeft(ms);
			if (!ms) clearInterval(timer);
		};
		const timer = setInterval(update, 250);
		update();
		return () => clearInterval(timer);
	}, [waitEnd]);
	const waiting = left > 0;
	useEffect(() => {
		if (!waiting) field.current?.focus();
	}, [waiting]);

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		if (waiting || checking) return;
		setChecking(true);
		setError(null);
		try {
			const { ok, waitMs } = await window.myLocalCam.settings.verifyUnlockPassword(password);
			if (ok) {
				onUnlock();
				return;
			}
			// With a wait, the password may not even have been checked.
			if (!waitMs) setError(t("Senha incorreta."));
			setWaitEnd(performance.now() + waitMs);
			setLeft(waitMs);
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
				<img src={logo} alt="" className="h-16 w-16" />
				<div className="text-center">
					<div className="eyebrow flex items-center justify-center gap-1.5">
						<Lock className="h-3 w-3" />
						{t("Sessão bloqueada")}
					</div>
					<h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-100">MyLocalCam</h1>
				</div>
				<form onSubmit={handleSubmit} className="flex w-64 flex-col gap-2.5">
					<input
						autoFocus
						ref={field}
						disabled={waiting}
						type="password"
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						placeholder={t("Senha")}
						className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-center text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
					/>
					<button
						type="submit"
						disabled={checking || waiting || !password}
						className="settings-primary w-full py-2.5"
					>
						{checking ? t("Verificando…") : t("Desbloquear")}
					</button>
					{error && (
						<p role="alert" className="text-center text-xs text-red-400">
							{error}
						</p>
					)}
					{waiting && (
						<p className="text-center text-xs text-zinc-400">
							{t("Muitas senhas erradas. Tente de novo em")} {formatWait(left)}.
						</p>
					)}
				</form>
			</div>
		</div>
	);
}
