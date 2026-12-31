import { locale, t } from "@shared/i18n";
import type { LinkState, PairedComputers, RecordingSummary, ServerState } from "@shared/server.types";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useUnsaved } from "../lib/unsaved";

const field =
	"w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none";
const links: Record<LinkState, string> = {
	connecting: t("conectando"),
	connected: t("conectado"),
	lost: t("sem resposta"),
	refused: t("acesso removido"),
	"update-app": t("atualize este app"),
	"update-server": t("atualize o servidor"),
};

function Choice({
	checked,
	disabled,
	label,
	onChoose,
	children,
}: {
	checked: boolean;
	disabled: boolean;
	label: string;
	onChoose: () => void;
	children: ReactNode;
}) {
	return (
		<label className="flex cursor-pointer items-start gap-3 rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 py-3">
			<input type="radio" name="camera-place" className="mt-1" checked={checked} disabled={disabled} onChange={onChoose} />
			<span className="min-w-0">
				<span className="block text-sm font-medium text-zinc-100">{label}</span>
				<span className="mt-0.5 block text-xs text-zinc-400">{children}</span>
			</span>
		</label>
	);
}

/** The computers that control the server, and the code for one more. */
function Computers({ onError }: { onError: (text: string) => void }) {
	const [list, setList] = useState<PairedComputers | null>(null);
	const [now, setNow] = useState(Date.now);
	const [copied, setCopied] = useState("");
	useEffect(() => {
		let active = true;
		const read = () =>
			void window.myLocalCam.server
				.computers()
				.then((value) => active && setList(value))
				.catch(() => {});
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "computers") read();
		});
		read();
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => {
			active = false;
			off();
			window.clearInterval(timer);
		};
	}, []);
	if (!list) return null;
	const pairing = list.pairing && list.pairing.expiresAt > now ? list.pairing : null;
	const left = pairing ? Math.min(300, Math.ceil((pairing.expiresAt - now) / 1000)) : 0;
	const attempt = (work: Promise<void>) => void work.catch(() => onError(t("Não foi possível concluir. Tente novamente.")));

	return (
		<div className="flex flex-col gap-3 border-t border-zinc-800/70 pt-5">
			<div className="flex items-center justify-between gap-4">
				<div>
					<h3 className="text-sm font-medium text-zinc-100">{t("Computadores conectados")}</h3>
					<p className="mt-0.5 text-xs text-zinc-400">
						{t("Controlam tudo no servidor, inclusive as senhas das câmeras. Remova os que não usa mais.")}
					</p>
				</div>
				<button
					type="button"
					className="settings-secondary shrink-0"
					onClick={() => attempt(window.myLocalCam.server.pairComputer())}
				>
					{pairing ? t("Gerar outro código") : t("Conectar outro computador")}
				</button>
			</div>
			{pairing && (
				<div className="text-xs leading-relaxed text-zinc-400">
					<p>{t("No outro computador, abra Ajustes, Onde ficam as câmeras, e cole:")}</p>
					<p className="mt-2 select-text break-all font-mono text-sm text-zinc-100">{pairing.code}</p>
					<div className="mt-2 flex flex-wrap items-center gap-3">
						<button
							type="button"
							className="settings-secondary"
							onClick={() =>
								void navigator.clipboard.writeText(pairing.code).then(
									() => setCopied(pairing.code),
									() => onError(t("Não foi possível copiar.")),
								)
							}
						>
							{t("Copiar código")}
						</button>
						<span role="status">{copied === pairing.code && t("Código copiado")}</span>
						<span className="tabular-nums">
							{t("Vale uma vez, por mais")} {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.
						</span>
					</div>
				</div>
			)}
			<ul aria-label={t("Computadores conectados")} className="divide-y divide-zinc-800 border-y border-zinc-800">
				{list.computers.map(({ id, name, connected, lastSeen }) => (
					<li key={id} className="flex items-center justify-between gap-4 py-2.5">
						<div className="min-w-0">
							<div className="truncate text-sm text-zinc-100">{name}</div>
							<p className="text-xs text-zinc-400">
								{connected
									? t("Conectado agora")
									: t("Usado em {0}", new Date(lastSeen).toLocaleDateString(locale(), { dateStyle: "short" }))}
							</p>
						</div>
						<button
							type="button"
							aria-label={t("Remover o acesso de {0}", name)}
							className="settings-secondary shrink-0"
							onClick={() => attempt(window.myLocalCam.server.removeComputer(id))}
						>
							{t("Remover")}
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}

export function ServerSettings({ server }: { server: ServerState }) {
	const { paired, active, link, localCameras } = server;
	const [code, setCode] = useState("");
	const [address, setAddress] = useState<string | null>(null);
	const [connecting, setConnecting] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [message, setMessage] = useState("");
	const [summary, setSummary] = useState<RecordingSummary | null>(null);
	const connected = link === "connected";
	const asking = !paired || connecting || link === "refused";
	useUnsaved(!!code || address !== null);

	useEffect(() => {
		setSummary(null);
		if (!connected) return;
		let current = true;
		const read = () =>
			void window.myLocalCam.server
				.recording()
				.then((value) => current && setSummary(value))
				.catch(() => {});
		read();
		const timer = window.setInterval(read, 5000);
		return () => {
			current = false;
			window.clearInterval(timer);
		};
	}, [connected]);

	async function run(work: () => Promise<unknown>) {
		setBusy(true);
		setError("");
		setMessage("");
		try {
			await work();
		} catch (problem) {
			// Electron puts the name of the call before the message.
			const text = problem instanceof Error ? problem.message.replace(/^Error invoking remote method .*?: (Error: )?/, "") : "";
			setError(text || t("Não foi possível concluir. Tente novamente."));
		} finally {
			setBusy(false);
		}
	}
	const { server: api } = window.myLocalCam;
	function pair(event: FormEvent) {
		event.preventDefault();
		void run(async () => {
			const result = await api.pair(code);
			if (!result.ok) throw new Error(result.message);
			setCode("");
			setConnecting(false);
			if (!active) setMessage(t("Servidor conectado. Escolha-o acima para usar as câmeras dele."));
		});
	}
	function move(event: FormEvent) {
		event.preventDefault();
		if (address === null) return;
		void run(async () => {
			await api.move(address);
			setAddress(null);
		});
	}

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Onde ficam as câmeras")}</h2>
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("O servidor de gravação é um computador com Debian que grava as câmeras o tempo todo, mesmo com este desligado.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				{paired && (
					<div role="radiogroup" aria-label={t("Onde ficam as câmeras")} className="flex flex-col gap-2.5">
						<Choice
							checked={!active}
							disabled={busy}
							label={t("Este computador")}
							onChoose={() => void run(() => api.use(false))}
						>
							{localCameras === 1 ? t("1 câmera") : t("{0} câmeras", localCameras)}
						</Choice>
						<Choice
							checked={active}
							disabled={busy}
							label={t("Servidor: {0}", paired.name)}
							onChoose={() => void run(() => api.use(true))}
						>
							{[
								paired.address,
								link && links[link],
								summary && t("gravando {0} de {1}", summary.recording, summary.cameras),
							]
								.filter(Boolean)
								.join(" · ")}
						</Choice>
						<p className="text-xs text-zinc-400">
							{t("Trocar recarrega as janelas. O cadastro de cada lado fica guardado, sem mudança.")}
						</p>
					</div>
				)}

				{!!summary?.warnings.length && (
					<ul aria-label={t("Avisos da gravação")} className="flex flex-col gap-1 text-xs text-amber-300">
						{summary.warnings.map((warning) => (
							<li key={warning}>{warning}</li>
						))}
					</ul>
				)}

				{asking && (
					<form onSubmit={pair} className="flex flex-col gap-2.5">
						<label htmlFor="server-code" className="text-sm font-medium text-zinc-100">
							{t("Conectar a um servidor")}
						</label>
						<p id="server-code-help" className="text-xs leading-relaxed text-zinc-400">
							{t("No servidor, rode o comando abaixo e cole aqui o código que ele mostrar. Vale por 5 minutos.")}
							<span className="mt-1 block select-text font-mono text-zinc-300">sudo mylocalcam-servidor parear</span>
						</p>
						<input
							id="server-code"
							aria-describedby="server-code-help"
							spellCheck={false}
							autoComplete="off"
							maxLength={500}
							placeholder={t("Código do servidor")}
							value={code}
							onChange={(event) => setCode(event.target.value)}
							className={`${field} font-mono`}
						/>
						<div className="flex flex-wrap gap-2.5">
							<button type="submit" className="settings-primary" disabled={busy || !code.trim()}>
								{busy ? t("Conectando…") : t("Conectar")}
							</button>
							{connecting && (
								<button
									type="button"
									className="settings-secondary"
									onClick={() => {
										setCode("");
										setConnecting(false);
									}}
								>
									{t("Cancelar")}
								</button>
							)}
						</div>
					</form>
				)}

				{paired && address !== null && (
					<form onSubmit={move} className="flex flex-col gap-2.5">
						<label htmlFor="server-address" className="text-sm font-medium text-zinc-100">
							{t("Novo endereço do servidor")}
						</label>
						<div className="flex flex-wrap items-center gap-2.5">
							<input
								id="server-address"
								autoFocus
								spellCheck={false}
								autoComplete="off"
								maxLength={64}
								value={address}
								onChange={(event) => setAddress(event.target.value)}
								className={`${field} max-w-xs font-mono`}
							/>
							<button type="submit" className="settings-primary" disabled={busy || !address.trim()}>
								{t("Salvar")}
							</button>
							<button type="button" className="settings-secondary" onClick={() => setAddress(null)}>
								{t("Cancelar")}
							</button>
						</div>
					</form>
				)}
				{paired && !asking && address === null && (
					<div className="flex flex-wrap gap-2.5">
						<button type="button" className="settings-secondary" onClick={() => setAddress(paired.address)}>
							{t("O endereço mudou")}
						</button>
						<button type="button" className="settings-secondary" onClick={() => setConnecting(true)}>
							{t("Usar outro código")}
						</button>
						<button type="button" className="settings-secondary" disabled={busy} onClick={() => void run(api.forget)}>
							{t("Esquecer o servidor")}
						</button>
					</div>
				)}
				{message && (
					<p role="status" className="text-xs text-zinc-300">
						{message}
					</p>
				)}
				{error && (
					<p role="alert" className="text-xs text-red-400">
						{error}
					</p>
				)}
				{connected && <Computers onError={setError} />}
			</div>
		</section>
	);
}
