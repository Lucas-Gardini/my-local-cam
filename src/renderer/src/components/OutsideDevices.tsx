import type { CameraViewModel } from "@shared/camera.types";
import { locale, t } from "@shared/i18n";
import type { OutsideDevice, OutsideState } from "@shared/outside.types";
import { type FormEvent, useEffect, useState } from "react";
import { Countdown, PairingCode, QrCode, usePairing } from "./PairingCode";

type Run = (work: () => Promise<OutsideState>) => Promise<boolean>;
type Cameras = Pick<CameraViewModel, "id" | "name">[];

function Choice({ label, cameras, chosen, onChange }: { label: string; cameras: Cameras; chosen: string[]; onChange: (ids: string[]) => void }) {
	return (
		<fieldset aria-label={label} className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-300">
			{cameras.map(({ id, name }) => (
				<label key={id} className="inline-flex cursor-pointer items-center gap-2">
					<input
						type="checkbox"
						checked={chosen.includes(id)}
						onChange={(event) => onChange(event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))}
					/>
					{name}
				</label>
			))}
			{!cameras.length && <span className="text-zinc-400">{t("Nenhuma câmera cadastrada.")}</span>}
		</fieldset>
	);
}

type Allowed = { recordings: boolean; control: boolean };
const NOTHING: Allowed = { recordings: false, control: false };
/** What was recorded, the movement and the voice go much further than a look at the present, so they are never chosen for the user. */
function Permissions({ allowed, onChange }: { allowed: Allowed; onChange: (allowed: Partial<Allowed>) => void }) {
	const option = (key: keyof Allowed, label: string) => (
		<label className="inline-flex cursor-pointer items-center gap-2">
			<input type="checkbox" checked={allowed[key]} onChange={(event) => onChange({ [key]: event.target.checked })} />
			{label}
		</label>
	);
	return (
		<fieldset className="text-xs text-zinc-300">
			<legend className="mb-2 text-sm text-zinc-100">{t("O que ele poderá fazer")}</legend>
			<div className="flex flex-wrap gap-x-5 gap-y-2">
				{option("recordings", t("Ver gravações"))}
				{option("control", t("Mover e falar"))}
			</div>
		</fieldset>
	);
}

function NewCode({ name, pairing: created }: { name: string; pairing: OutsideState["pairing"] }) {
	const pairing = usePairing(created);
	if (!pairing) return null;
	return (
		<div className="flex flex-wrap items-center gap-5">
			<QrCode text={`https://${name}/#${pairing.code}`} />
			<div className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-400">
				<ol className="list-decimal space-y-1 pl-4">
					<li>{t("No celular, leia o QR code com a câmera.")}</li>
					<li>{t("Instale o app na tela de início, como a página mostrar.")}</li>
					<li>{t("Abra o app e, se ele pedir, digite o código:")}</li>
				</ol>
				<PairingCode code={pairing.code} />
				<Countdown left={pairing.left} />
			</div>
		</div>
	);
}

function describe({ cameraIds, recordings, control, lastSeen, lastAddress, watching }: OutsideDevice) {
	const cameras = [t("Nenhuma câmera"), t("1 câmera")][cameraIds.length] ?? t("{0} câmeras", cameraIds.length);
	const use = watching
		? t("Assistindo agora")
		: t("Último uso: {0}", new Date(lastSeen).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }));
	return [cameras, recordings && t("vê gravações"), control && t("move e fala"), use, lastAddress].filter(Boolean).join(" · ");
}

function Device({ device, cameras, run }: { device: OutsideDevice; cameras: Cameras; run: Run }) {
	const [draft, setDraft] = useState<({ name: string; cameraIds: string[] } & Allowed) | null>(null);
	const { outside } = window.myLocalCam;
	async function save(event: FormEvent) {
		event.preventDefault();
		if (draft && (await run(() => outside.changeDevice(device.id, draft)))) setDraft(null);
	}
	return (
		<li className="py-2.5">
			<div className="flex items-center justify-between gap-4">
				<div className="min-w-0">
					<div className="truncate text-sm text-zinc-100">{device.name}</div>
					<p className="select-text break-words text-xs text-zinc-400">{describe(device)}</p>
				</div>
				<div className="flex shrink-0 gap-2">
					{!draft && (
						<button
							type="button"
							aria-label={t("Editar {0}", device.name)}
							className="settings-secondary"
							onClick={() => setDraft({ name: device.name, cameraIds: device.cameraIds, recordings: device.recordings, control: device.control })}
						>
							{t("Editar")}
						</button>
					)}
					<button
						type="button"
						aria-label={t("Remover o acesso de {0}", device.name)}
						className="settings-secondary"
						onClick={() => void run(() => outside.revoke(device.id))}
					>
						{t("Remover")}
					</button>
				</div>
			</div>
			{draft && (
				<form onSubmit={(event) => void save(event)} className="mt-3 flex flex-col gap-3">
					<input
						autoFocus
						required
						maxLength={40}
						aria-label={t("Nome do aparelho")}
						value={draft.name}
						onChange={(event) => setDraft({ ...draft, name: event.target.value })}
						className="w-full max-w-xs rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-500 focus:outline-none"
					/>
					<Choice
						label={t("Câmeras deste aparelho")}
						cameras={cameras}
						chosen={draft.cameraIds}
						onChange={(cameraIds) => setDraft({ ...draft, cameraIds })}
					/>
					<Permissions allowed={draft} onChange={(allowed) => setDraft({ ...draft, ...allowed })} />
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

/** Who may come from the internet. The code is only born here, in the local network. */
export function OutsideDevices({ state, name, busy, run }: { state: OutsideState; name: string; busy: boolean; run: Run }) {
	const [cameras, setCameras] = useState<Cameras>([]);
	const [chosen, setChosen] = useState<({ cameraIds: string[] } & Allowed) | null>(null);
	const [ending, setEnding] = useState(false);
	const { outside } = window.myLocalCam;
	useEffect(() => {
		const read = () => void window.myLocalCam.cameras.list().then(setCameras).catch(() => {});
		read();
		return window.myLocalCam.session.onChange((kind) => {
			if (kind === "data" || kind === "restore") read();
		});
	}, []);

	async function create(event: FormEvent) {
		event.preventDefault();
		if (chosen && (await run(() => outside.pair(chosen.cameraIds, { recordings: chosen.recordings, control: chosen.control })))) setChosen(null);
	}
	return (
		<>
			{state.enabled && (
				<div className="flex items-center justify-between gap-4">
					<p className="text-xs text-zinc-400">{t("O acesso vence após 14 dias sem uso.")}</p>
					{!chosen && (
						<button type="button" className="settings-secondary shrink-0" onClick={() => setChosen({ cameraIds: [], ...NOTHING })}>
							{state.pairing ? t("Gerar outro código") : t("Liberar um celular")}
						</button>
					)}
				</div>
			)}
			{state.enabled && chosen && (
				<form onSubmit={(event) => void create(event)} className="flex flex-col gap-3">
					<div className="text-sm text-zinc-100">{t("Câmeras que ele poderá ver")}</div>
					<Choice label={t("Câmeras que ele poderá ver")} cameras={cameras} chosen={chosen.cameraIds} onChange={(cameraIds) => setChosen({ ...chosen, cameraIds })} />
					<Permissions allowed={chosen} onChange={(allowed) => setChosen({ ...chosen, ...allowed })} />
					<div className="flex gap-2">
						<button type="submit" className="settings-primary" disabled={busy || !chosen.cameraIds.length}>
							{t("Criar código")}
						</button>
						<button type="button" className="settings-secondary" onClick={() => setChosen(null)}>
							{t("Cancelar")}
						</button>
					</div>
				</form>
			)}
			{state.enabled && !chosen && <NewCode name={name} pairing={state.pairing} />}
			{state.devices.length > 0 && (
				<>
					<ul aria-label={t("Celulares com acesso fora de casa")} className="divide-y divide-zinc-800 border-y border-zinc-800">
						{state.devices.map((device) => (
							<Device key={device.id} device={device} cameras={cameras} run={run} />
						))}
					</ul>
					<div className="flex flex-wrap gap-2.5">
						{ending ? (
							<>
								<button
									type="button"
									className="settings-secondary"
									disabled={busy}
									onClick={() => void run(() => outside.revoke(null)).then(() => setEnding(false))}
								>
									{t("Confirmar: encerrar todos")}
								</button>
								<button type="button" className="settings-secondary" onClick={() => setEnding(false)}>
									{t("Cancelar")}
								</button>
							</>
						) : (
							<button type="button" className="settings-secondary" onClick={() => setEnding(true)}>
								{t("Encerrar todos os acessos")}
							</button>
						)}
					</div>
				</>
			)}
		</>
	);
}
