import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import type { RemoteDevice, RemoteKeepAwake, RemoteState } from "@shared/remote.types";
import { cleanRemoteName, remoteHost } from "@shared/remoteName";
import qrcode from "qrcode-generator";
import { type FormEvent, useEffect, useState } from "react";
import { useServer } from "../stores/serverStore";
import { useRemote } from "../stores/remoteStore";
import { Toggle } from "./Toggle";
import { Scope } from "./Scope";

function QrCode({ text }: { text: string }) {
	const qr = qrcode(0, "M");
	qr.addData(text);
	qr.make();
	const size = qr.getModuleCount();
	let path = "";
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
	// Fixed colours: readers need dark on light in both themes.
	return (
		<svg
			role="img"
			aria-label={t("QR code para conectar um aparelho")}
			viewBox={`-3 -3 ${size + 6} ${size + 6}`}
			className="h-44 w-44 shrink-0 rounded-xl"
			style={{ background: "#fff" }}
			shapeRendering="crispEdges"
		>
			<path d={path} fill="#000" />
		</svg>
	);
}

function lastUse(time: number) {
	const days = Math.floor((Date.now() - time) / 86_400_000);
	return days < 1 ? t("Usado hoje") : t("Usado há {0} {1}", days, days === 1 ? t("dia") : t("dias"));
}

function Pairing({ remote, address }: { remote: RemoteState; address: string }) {
	const [now, setNow] = useState(Date.now);
	const [copied, setCopied] = useState<{ link: string; ok: boolean } | null>(null);
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);
	const { pairing } = remote;
	if (!pairing || pairing.expiresAt <= now) return null;
	const url = `http://${address}:${remote.port}`;
	const link = `${url}/#${pairing.code}`;
	const result = copied?.link === link ? copied : null;
	async function copy() {
		const ok = await navigator.clipboard.writeText(link).then(
			() => true,
			() => false,
		);
		setCopied({ link, ok });
	}
	const left = Math.min(300, Math.ceil((pairing.expiresAt - now) / 1000));
	return (
		<div className="flex flex-wrap items-center gap-5">
			<QrCode text={link} />
			<div className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-400">
				<p>{t("No celular, leia o QR code com a câmera. Em outro computador, abra o link: ele conecta direto.")}</p>
				<div className="mt-2 flex flex-wrap items-center gap-3">
					<button type="button" className="settings-secondary" onClick={() => void copy()}>
						{t("Copiar link")}
					</button>
					<span role="status" className={result && !result.ok ? "text-red-400" : undefined}>
						{result && (result.ok ? t("Link copiado") : t("Não foi possível copiar. Use o endereço e o código."))}
					</span>
				</div>
				<p className="mt-3">{t("Na TV, abra o endereço e digite o código:")}</p>
				<p className="mt-2 select-text font-mono text-sm text-zinc-100">{url}</p>
				{address === remote.hostname && (
					<p className="mt-1">{t("Se o endereço fixo não abrir nesse aparelho, escolha um IP acima.")}</p>
				)}
				<p className="mt-1 select-text font-mono text-xl font-semibold tracking-widest text-zinc-100">
					{pairing.code.slice(0, 4)}-{pairing.code.slice(4)}
				</p>
				<p className="mt-2 tabular-nums">
					{t("Vale para um aparelho, por mais")} {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.
				</p>
			</div>
		</div>
	);
}

function Device({
	device,
	cameras,
	onSave,
	onRevoke,
}: {
	device: RemoteDevice;
	/** Shared with all devices. */
	cameras: CameraViewModel[];
	onSave: (input: { name: string; cameraIds: string[] | null; recordings: boolean }) => Promise<boolean>;
	onRevoke: () => void;
}) {
	const [draft, setDraft] = useState<{ name: string; cameraIds: string[] | null; recordings: boolean } | null>(null);
	const server = !!useServer();
	const own = device.cameraIds;

	async function save(event: FormEvent) {
		event.preventDefault();
		if (draft && (await onSave(draft))) setDraft(null);
	}
	return (
		<li className="py-2.5">
			<div className="flex items-center justify-between gap-4">
				<div className="min-w-0">
					<div className="truncate text-sm text-zinc-100">{device.name}</div>
					<p className="text-xs text-zinc-400">
						{device.watching ? t("Assistindo agora") : lastUse(device.lastSeen)}
						{own && ` · ${own.length === 1 ? t("1 câmera") : t("{0} câmeras", own.length)}`}
						{server && !device.recordings && ` · ${t("só ao vivo")}`}
					</p>
				</div>
				<div className="flex shrink-0 gap-2">
					{!draft && (
						<button
							type="button"
							aria-label={t("Editar {0}", device.name)}
							className="settings-secondary"
							onClick={() => setDraft({ name: device.name, cameraIds: own, recordings: device.recordings })}
						>
							{t("Editar")}
						</button>
					)}
					<button
						type="button"
						aria-label={t("Remover o acesso de {0}", device.name)}
						className="settings-secondary"
						onClick={onRevoke}
					>
						{t("Remover")}
					</button>
				</div>
			</div>
			{draft && (
				<form onSubmit={(event) => void save(event)} className="mt-3 flex flex-col gap-3 text-xs text-zinc-300">
					<input
						autoFocus
						required
						maxLength={40}
						aria-label={t("Nome do aparelho")}
						value={draft.name}
						onChange={(event) => setDraft({ ...draft, name: event.target.value })}
						className="w-full max-w-xs rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-500 focus:outline-none"
					/>
					<label className="inline-flex cursor-pointer items-center gap-2">
						<input
							type="checkbox"
							checked={!draft.cameraIds}
							onChange={(event) =>
								setDraft({ ...draft, cameraIds: event.target.checked ? null : cameras.map(({ id }) => id) })
							}
						/>
						{t("Todas as câmeras liberadas, inclusive as que eu liberar depois")}
					</label>
					{draft.cameraIds && (
						<fieldset aria-label={t("Câmeras deste aparelho")} className="flex flex-wrap gap-x-5 gap-y-2 pl-6">
							{cameras.map(({ id, name }) => (
								<label key={id} className="inline-flex cursor-pointer items-center gap-2">
									<input
										type="checkbox"
										checked={draft.cameraIds?.includes(id)}
										onChange={(event) =>
											setDraft({
												...draft,
												cameraIds: event.target.checked
													? [...(draft.cameraIds ?? []), id]
													: (draft.cameraIds ?? []).filter((other) => other !== id),
											})
										}
									/>
									{name}
								</label>
							))}
						</fieldset>
					)}
					{server && (
						<label className="inline-flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								checked={draft.recordings}
								onChange={(event) => setDraft({ ...draft, recordings: event.target.checked })}
							/>
							{t("Pode rever gravações")}
						</label>
					)}
					<div className="flex gap-2">
						<button type="submit" className="settings-primary" disabled={!draft.name.trim()}>
							{t("Salvar")}
						</button>
						<button type="button" className="settings-secondary" onClick={() => setDraft(null)}>
							{t("Cancelar")}
						</button>
					</div>
				</form>
			)}
		</li>
	);
}

/** The name of the fixed address. Only the middle belongs to the user. */
function AddressName({ remote }: { remote: RemoteState }) {
	const [draft, setDraft] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const typed = draft ?? remote.name ?? "";
	const name = cleanRemoteName(typed);
	const changing = draft !== null && (!name || name !== remote.name);

	async function save(event: FormEvent) {
		event.preventDefault();
		if (typed.trim() && !name) return setError(t("Use letras ou números no nome."));
		setError("");
		setSaving(true);
		const renamed = await window.myLocalCam.remote.rename(typed).catch(() => false);
		setSaving(false);
		if (renamed) setDraft(null);
		else setError(t("Esse nome já está em uso na rede ou a rede não respondeu. O anterior foi mantido."));
	}
	return (
		<form onSubmit={(event) => void save(event)} className="flex flex-col gap-2 text-xs text-zinc-400">
			<label htmlFor="remote-name" className="text-sm font-medium text-zinc-100">
				{t("Nome do endereço")}
			</label>
			<div className="flex flex-wrap items-center gap-2">
				<span className="font-mono">mylocalcam-</span>
				<input
					id="remote-name"
					maxLength={40}
					spellCheck={false}
					autoComplete="off"
					disabled={saving}
					aria-describedby="remote-name-help"
					value={typed}
					onChange={(event) => {
						setDraft(event.target.value);
						setError("");
					}}
					className="w-44 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
				/>
				<span className="font-mono">.local</span>
				<button type="submit" className="settings-secondary" disabled={!changing || saving}>
					{saving ? t("Salvando…") : t("Salvar nome")}
				</button>
			</div>
			<div id="remote-name-help" className="leading-relaxed">
				<p>{t("Em branco, o app sorteia um nome.")}</p>
				{changing && name && name !== typed && <p>{t("Vai ficar {0}", remoteHost(name))}</p>}
				{changing && remote.devices.length > 0 && (
					<p>{t("Quem usa o endereço com nome terá de se conectar de novo, com outro link.")}</p>
				)}
				{!changing && !remote.hostname && (
					<p>{t("Este nome não está ativo agora. Se outro computador o usa, escolha outro.")}</p>
				)}
			</div>
			{error && (
				<p role="alert" className="text-red-400">
					{error}
				</p>
			)}
		</form>
	);
}

export function RemoteSettings() {
	const remote = useRemote();
	const server = useServer();
	const [cameras, setCameras] = useState<CameraViewModel[]>([]);
	const [chosen, setChosen] = useState("");
	const [error, setError] = useState("");
	useEffect(() => {
		void window.myLocalCam.cameras.list().then((list) => setCameras(list.filter((c) => c.enabled)))
			.catch(() => {});
	}, []);
	if (!remote) return null;

	async function run(action: () => Promise<unknown>) {
		setError("");
		try {
			await action();
			return true;
		} catch {
			setError(t("Não foi possível concluir. Tente novamente."));
			return false;
		}
	}
	const api = window.myLocalCam.remote;
	const addresses = remote.hostname
		? [{ name: t("Endereço fixo"), address: remote.hostname }, ...remote.addresses]
		: remote.addresses;
	const address = addresses.some((a) => a.address === chosen) ? chosen : addresses[0]?.address;

	return (
		<section className="grid gap-6 border-t border-zinc-800/90 py-7 md:grid-cols-[240px_1fr]">
			<div>
				<h2 className="text-sm font-semibold text-zinc-100">{t("Acesso por outros aparelhos")}</h2>
				<Scope server />
				<p className="mt-1 text-xs leading-relaxed text-zinc-400">
					{t("Veja as câmeras no navegador do celular, da TV ou de outro computador. Só para assistir: ninguém altera nada de fora.")}
				</p>
			</div>
			<div className="flex flex-col gap-5">
				<div className="flex items-center justify-between gap-4">
					<div>
						<div className="text-sm font-medium text-zinc-100">{t("Permitir acesso")}</div>
						<p className="mt-0.5 text-xs text-zinc-400">
							{server
								? t("Funciona na rede de casa, com o servidor ligado. Este computador pode ficar desligado.")
								: t("Funciona na rede de casa, com o MyLocalCam aberto e desbloqueado. Se o sistema perguntar, permita só em redes privadas.")}
						</p>
					</div>
					<Toggle
						checked={remote.enabled}
						label={t("Permitir acesso por outros aparelhos")}
						onChange={(enabled) => void run(() => api.update({ enabled }))}
					/>
				</div>

				{remote.enabled && remote.error && (
					<p role="alert" className="text-xs text-red-400">
						{t("Não foi possível abrir o acesso. Desligue e ligue novamente, ou reinicie o app.")}
					</p>
				)}
				{remote.enabled && remote.port !== null && !address && (
					<p className="text-xs text-zinc-400">{t("Conecte o computador à rede de casa para usar o acesso.")}</p>
				)}

				{remote.enabled && remote.port !== null && address && (
					<>
						<fieldset>
							<legend className="text-sm font-medium text-zinc-100">{t("Câmeras liberadas")}</legend>
							<div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-300">
								{cameras.map((camera) => (
									<label key={camera.id} className="inline-flex cursor-pointer items-center gap-2">
										<input
											type="checkbox"
											checked={remote.cameraIds.includes(camera.id)}
											onChange={(event) =>
												void run(() =>
													api.update({
														cameraIds: event.target.checked
															? [...remote.cameraIds, camera.id]
															: remote.cameraIds.filter((id) => id !== camera.id),
													}),
												)
											}
										/>
										{camera.name}
									</label>
								))}
								{!cameras.length && <span className="text-zinc-400">{t("Nenhuma câmera cadastrada.")}</span>}
							</div>
						</fieldset>

						{!server && (
							<label className="flex items-center justify-between gap-4">
								<span>
									<span className="block text-sm font-medium text-zinc-100">{t("Evitar que o computador suspenda")}</span>
									<span className="mt-0.5 block text-xs text-zinc-400">
										{t("Só enquanto algum aparelho assiste. A tela ainda pode apagar.")}
									</span>
								</span>
								<select
									id="remote-keep-awake"
									className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
									value={remote.keepAwake}
									onChange={(event) => {
										const keepAwake = event.target.value as RemoteKeepAwake;
										void run(() => api.update({ keepAwake }));
									}}
								>
									<option value="plugged">{t("Só na tomada")}</option>
									<option value="always">{t("Sempre")}</option>
									<option value="never">{t("Nunca")}</option>
								</select>
							</label>
						)}

						<AddressName remote={remote} />

						<div className="flex items-center justify-between gap-4">
							<div>
								<div className="text-sm font-medium text-zinc-100">{t("Conectar um aparelho")}</div>
								<p className="mt-0.5 text-xs text-zinc-400">
									{t("O acesso vence após 30 dias sem uso. Cada uso renova o prazo.")}
								</p>
							</div>
							<button type="button" className="settings-secondary shrink-0" onClick={() => void run(api.pair)}>
								{remote.pairing ? t("Gerar outro código") : t("Gerar código")}
							</button>
						</div>
						{addresses.length > 1 && (
							<label className="flex items-center justify-between gap-4 text-xs text-zinc-400">
								{t("Endereço usado no código")}
								<select
									className="min-w-0 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
									value={address}
									onChange={(event) => setChosen(event.target.value)}
								>
									{addresses.map((entry) => (
										<option key={entry.address} value={entry.address}>
											{entry.name} ({entry.address})
										</option>
									))}
								</select>
							</label>
						)}
						<Pairing remote={remote} address={address} />

						{remote.devices.length > 0 && (
							<ul aria-label={t("Aparelhos com acesso")} className="divide-y divide-zinc-800 border-y border-zinc-800">
								{remote.devices.map((device) => (
									<Device
										key={device.id}
										device={device}
										cameras={cameras.filter(({ id }) => remote.cameraIds.includes(id))}
										onSave={(input) => run(() => api.changeDevice(device.id, input))}
										onRevoke={() => void run(() => api.revoke(device.id))}
									/>
								))}
							</ul>
						)}
						<p className="text-xs leading-relaxed text-zinc-400">
							{t("Para ter um ícone no iPhone, abra a página no Safari e use Compartilhar → Adicionar à Tela de Início. No Android, use o menu do Chrome → Adicionar à tela inicial.")}
						</p>
						<p className="text-xs leading-relaxed text-zinc-400">
							{t("Na rede de casa, a transmissão não é criptografada. Não libere o acesso em redes públicas nem abra portas no roteador.")}
						</p>
					</>
				)}
				{error && (
					<p role="alert" className="text-xs text-red-400">
						{error}
					</p>
				)}
			</div>
		</section>
	);
}
