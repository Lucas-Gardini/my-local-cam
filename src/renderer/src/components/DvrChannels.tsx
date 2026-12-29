import { t } from "@shared/i18n";
import type { DvrChannel, ImportResult } from "@shared/camera.types";
import { type DvrKind, dvrAddress } from "@shared/dvr";
import { Search, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { scanChannels } from "../lib/dvrScan";
import { useUnsaved } from "../lib/unsaved";

export type DvrDestination = "new" | "current" | "none";

/** A recorder found in the network. */
export interface DvrStart {
	kind: DvrKind;
	address: string;
	name: string | null;
	channels: number | null;
}

interface DvrChannelsProps {
	start?: DvrStart | null;
	layoutName: string;
	fieldClasses: string;
	onClose: () => void;
	onSaved: (result: ImportResult, destination: DvrDestination, dvrName: string) => Promise<void>;
}

interface Row extends DvrChannel {
	name: string;
	checked: boolean;
	state: "waiting" | "testing" | "online" | "failed";
	message: string;
}

const stateLabel = (row: Row) =>
	row.registered
		? t("Já cadastrado")
		: { waiting: t("Não testado"), testing: t("Testando…"), online: t("Com imagem"), failed: row.message }[row.state];

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Finds the channels of a DVR and registers the chosen ones at once. */
export function DvrChannels({ start, layoutName, fieldClasses, onClose, onSaved }: DvrChannelsProps) {
	const [kind, setKind] = useState<DvrKind>(start?.kind ?? "xm");
	const [address, setAddress] = useState(start?.address ?? "");
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [name, setName] = useState(start?.name ?? "DVR");
	const [count, setCount] = useState(String(start?.channels ?? 8));
	const [rows, setRows] = useState<Row[]>([]);
	const [destination, setDestination] = useState<DvrDestination>("new");
	const [busy, setBusy] = useState<"scan" | "save" | null>(null);
	const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
	const scan = useRef(0);
	useUnsaved(!!address || !!password || rows.length > 0);
	useEffect(
		() => () => {
			scan.current++;
		},
		[],
	);

	const change = (channel: number, values: Partial<Row>) =>
		setRows((current) => current.map((row) => (row.channel === channel ? { ...row, ...values } : row)));
	/** The channels found belong to the data that was typed. */
	const edit = (set: (value: string) => void) => (value: string) => {
		set(value);
		setRows([]);
		setMessage(null);
	};

	async function search(event: FormEvent) {
		event.preventDefault();
		const xaddrs = dvrAddress(kind, address);
		if (!xaddrs) {
			setMessage({ error: true, text: t("Informe o IP do DVR, como 192.168.0.10. Usuário e senha vão nos campos próprios.") });
			return;
		}
		const id = ++scan.current;
		const stopped = () => id !== scan.current;
		setBusy("scan");
		setMessage(null);
		setRows([]);
		try {
			const found = await window.myLocalCam.cameras.dvrChannels({ xaddrs, username, password, count: Number(count) });
			if (stopped()) return;
			if (!found.ok) {
				setMessage({ error: true, text: found.message });
				return;
			}
			const label = name.trim() || "DVR";
			setRows(
				found.channels.map((channel) => ({
					...channel,
					name: `${label} · Canal ${channel.channel}`,
					checked: false,
					state: "waiting",
					message: "",
				})),
			);
			const free = found.channels.filter((channel) => !channel.registered);
			if (!free.length) {
				setMessage({ error: false, text: t("Todos os canais deste DVR já estão cadastrados.") });
				return;
			}
			const end = await scanChannels(
				free,
				(channel) =>
					window.myLocalCam.cameras.testChannel({
						name: label,
						xaddrs: channel.xaddrs,
						username,
						password,
						lowQualityUrl: "",
						highQualityUrl: "",
					}),
				{
					onStart: ({ channel }) => change(channel, { state: "testing" }),
					onResult: ({ channel }, result) =>
						change(channel, {
							state: result.ok ? "online" : "failed",
							message: result.message,
							...(result.ok && { checked: true }),
						}),
					stopped,
				},
			);
			if (end === "refused")
				setMessage({
					error: true,
					text: t("O DVR recusou o usuário ou a senha. A busca parou para ele não bloquear o acesso. Corrija e busque de novo."),
				});
			if (end === "done")
				setMessage({ error: false, text: t("Busca concluída. Canais sem imagem podem ser marcados mesmo assim.") });
		} catch (error) {
			if (!stopped()) setMessage({ error: true, text: errorText(error) });
		} finally {
			if (!stopped()) setBusy(null);
		}
	}

	function stop() {
		scan.current++;
		setBusy(null);
		setRows((current) => current.map((row) => (row.state === "testing" ? { ...row, state: "waiting" } : row)));
		setMessage({ error: false, text: t("Busca interrompida. Marque os canais que quer cadastrar.") });
	}

	const chosen = rows.filter((row) => row.checked && !row.registered);

	async function save() {
		setBusy("save");
		setMessage(null);
		try {
			const result = await window.myLocalCam.cameras.importJson(
				JSON.stringify(
					chosen.map((row) => ({
						name: row.name.trim(),
						xaddrs: row.xaddrs,
						username,
						password,
						low_quality_url: "",
						high_quality_url: "",
					})),
				),
			);
			await onSaved(result, destination, name.trim() || "DVR");
			if (!result.errors.length) {
				onClose();
				return;
			}
			const failed = new Map(result.errors.map((error) => [chosen[error.index].channel, error.message]));
			setRows((current) =>
				current.map((row) => {
					if (!chosen.some(({ channel }) => channel === row.channel)) return row;
					const reason = failed.get(row.channel);
					return reason
						? { ...row, state: "failed", message: reason }
						: { ...row, registered: true, checked: false };
				}),
			);
			// The new layout already exists and is now the current one.
			if (result.imported && destination === "new") setDestination("current");
			setMessage({
				error: true,
				text: t("{0} de {1} canais cadastrados. Os que falharam continuam marcados.", result.imported, chosen.length),
			});
		} catch (error) {
			setMessage({ error: true, text: errorText(error) });
		} finally {
			setBusy(null);
		}
	}

	const label = "mb-1.5 block text-xs font-medium text-zinc-300";

	return (
		<section className="rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-5">
			<div className="mb-4 flex items-start justify-between gap-3">
				<div>
					<h2 className="text-sm font-semibold text-zinc-100">{t("Adicionar canais de um DVR")}</h2>
					<p className="mt-0.5 text-xs text-zinc-400">
						{t("Busca os canais do gravador e cadastra de uma vez os que você escolher.")}
					</p>
				</div>
				<button
					type="button"
					aria-label={t("Fechar DVR")}
					onClick={onClose}
					className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
				>
					<X className="h-4 w-4" />
				</button>
			</div>

			<form onSubmit={(event) => void search(event)}>
				<fieldset disabled={busy !== null} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					<div>
						<label htmlFor="dvr-kind" className={label}>
							{t("Tipo")}
						</label>
						<select
							id="dvr-kind"
							value={kind}
							onChange={(event) => edit((value) => setKind(value as DvrKind))(event.target.value)}
							className={fieldClasses}
						>
							<option value="xm">XMEye / DVR-IP</option>
							<option value="onvif">ONVIF</option>
						</select>
					</div>
					<div>
						<label htmlFor="dvr-address" className={label}>
							{t("IP do DVR")}
						</label>
						<input
							id="dvr-address"
							required
							placeholder="192.168.0.10"
							value={address}
							onChange={(event) => edit(setAddress)(event.target.value)}
							className={`${fieldClasses} font-mono`}
						/>
					</div>
					{kind === "xm" && (
						<div>
							<label htmlFor="dvr-count" className={label}>
								{t("Número de canais")}
							</label>
							<input
								id="dvr-count"
								type="number"
								required
								min={1}
								max={64}
								value={count}
								onChange={(event) => edit(setCount)(event.target.value)}
								className={fieldClasses}
							/>
						</div>
					)}
					<div>
						<label htmlFor="dvr-user" className={label}>
							{t("Usuário")}
						</label>
						<input
							id="dvr-user"
							placeholder="admin"
							value={username}
							onChange={(event) => edit(setUsername)(event.target.value)}
							className={fieldClasses}
						/>
					</div>
					<div>
						<label htmlFor="dvr-pass" className={label}>
							{t("Senha")}
						</label>
						<input
							id="dvr-pass"
							type="password"
							value={password}
							onChange={(event) => edit(setPassword)(event.target.value)}
							className={fieldClasses}
						/>
					</div>
					<div>
						<label htmlFor="dvr-name" className={label}>
							{t("Nome do DVR")}
						</label>
						<input
							id="dvr-name"
							maxLength={60}
							placeholder={t("Ex.: Loja")}
							value={name}
							onChange={(event) => edit(setName)(event.target.value)}
							className={fieldClasses}
						/>
					</div>
				</fieldset>
				<div className="mt-3">
					{busy === "scan" ? (
						<button type="button" onClick={stop} className="settings-secondary">
							{t("Parar busca")}
						</button>
					) : (
						<button
							type="submit"
							disabled={busy !== null}
							className={`${rows.length ? "settings-secondary" : "settings-primary"} flex items-center gap-1.5`}
						>
							<Search className="h-3.5 w-3.5" />
							{rows.length ? t("Buscar de novo") : t("Buscar canais")}
						</button>
					)}
				</div>
			</form>

			{rows.length > 0 && (
				<ul aria-label={t("Canais do DVR")} className="mt-4 flex max-h-80 flex-col gap-1.5 overflow-y-auto">
					{rows.map((row) => (
						<li key={row.channel} className="flex items-center gap-3 rounded-xl border border-zinc-800/80 px-3 py-2">
							<input
								type="checkbox"
								aria-label={t("Cadastrar canal {0}", row.channel)}
								checked={row.checked}
								disabled={busy !== null || row.registered}
								onChange={(event) => change(row.channel, { checked: event.target.checked })}
								className="accent-white"
							/>
							<input
								aria-label={t("Nome do canal {0}", row.channel)}
								value={row.name}
								disabled={busy !== null || row.registered}
								onChange={(event) => change(row.channel, { name: event.target.value })}
								className={`${fieldClasses} min-w-0 flex-1 py-1.5`}
							/>
							<span
								className={`w-2/5 text-right text-xs first-letter:uppercase ${
									row.state === "online" && !row.registered ? "text-zinc-100" : "text-zinc-400"
								}`}
							>
								{stateLabel(row)}
							</span>
						</li>
					))}
				</ul>
			)}

			{message && (
				<p
					role={message.error ? "alert" : "status"}
					className={`mt-3 text-xs ${message.error ? "text-red-400" : "text-zinc-400"}`}
				>
					{message.text}
				</p>
			)}

			{rows.some((row) => !row.registered) && (
				<div className="mt-4 flex flex-wrap items-end gap-3">
					<div>
						<label htmlFor="dvr-destination" className={label}>
							{t("Mostrar em")}
						</label>
						<select
							id="dvr-destination"
							value={destination}
							disabled={busy !== null}
							onChange={(event) => setDestination(event.target.value as DvrDestination)}
							className={fieldClasses}
						>
							<option value="new">{t("Novo layout (")}{name.trim() || "DVR"})</option>
							<option value="current">{t("Layout atual (")}{layoutName})</option>
							<option value="none">{t("Nenhum layout")}</option>
						</select>
					</div>
					<button
						type="button"
						disabled={busy !== null || !chosen.length || chosen.some((row) => !row.name.trim())}
						onClick={() => void save()}
						className="settings-primary"
					>
						{busy === "save"
							? t("Cadastrando…")
							: chosen.length === 1
								? "Cadastrar 1 canal"
								: `Cadastrar ${chosen.length} canais`}
					</button>
				</div>
			)}
		</section>
	);
}
