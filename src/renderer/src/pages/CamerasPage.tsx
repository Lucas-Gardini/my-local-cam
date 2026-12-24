import { type FormEvent, useEffect, useRef, useState } from "react";
import {
	ChevronRight,
	PlugZap,
	Plus,
	Radar,
	RefreshCw,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import type { CameraInput, CameraMutation } from "@shared/camera.types";
import { isXmAddress, parseXmAddress } from "@shared/xmeye";
import type { PlayerState } from "../lib/player";
import type { useCameras } from "../stores/cameraStore";

interface CamerasPageProps {
	camerasState: ReturnType<typeof useCameras>;
	cameraStatuses: Record<string, PlayerState>;
}

const emptyForm: CameraInput = {
	name: "",
	xaddrs: "",
	username: "",
	password: "",
	lowQualityUrl: "",
	highQualityUrl: "",
	enabled: true,
};

export function CamerasPage({ camerasState, cameraStatuses }: CamerasPageProps) {
	const { cameras, refresh } = camerasState;
	const [form, setForm] = useState<CameraInput>(emptyForm);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);

	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<{
		ok: boolean;
		message: string;
	} | null>(null);

	const [importText, setImportText] = useState("");
	const [importOpen, setImportOpen] = useState(false);
	const [importMessage, setImportMessage] = useState<string | null>(null);

	const [pending, setPending] = useState(false);
	const [discovering, setDiscovering] = useState(false);
	const [found, setFound] = useState<string[]>([]);
	const [discoveryMessage, setDiscoveryMessage] = useState("");
	const discoveryId = useRef(0);
	const nameInputRef = useRef<HTMLInputElement>(null);

	useEffect(
		() => () => {
			discoveryId.current++;
			void window.myLocalCam.cameras.cancelDiscovery().catch(() => {});
		},
		[],
	);

	async function discovery() {
		const id = ++discoveryId.current;
		setFound([]);
		setDiscoveryMessage("");
		if (discovering) {
			setDiscovering(false);
			await window.myLocalCam.cameras.cancelDiscovery().catch(() => {});
			return;
		}
		setDiscovering(true);
		try {
			const devices = await window.myLocalCam.cameras.discover();
			if (id !== discoveryId.current) return;
			setFound(devices);
			setDiscoveryMessage(
				devices.length
					? "Escolha um dispositivo e confirme os dados no formulário."
					: "Nenhuma câmera ONVIF encontrada.",
			);
		} catch {
			if (id === discoveryId.current) setDiscoveryMessage("Falha na descoberta ONVIF.");
		} finally {
			if (id === discoveryId.current) setDiscovering(false);
		}
	}

	const [warning, setWarning] = useState("");
	const [importing, setImporting] = useState(false);
	const isXmEye = isXmAddress(form.xaddrs);
	let xmAddress: { host: string; port: number; channel: number } | null = null;
	let xmError: string | null = null;
	if (isXmEye) {
		try {
			xmAddress = parseXmAddress(form.xaddrs);
		} catch (error) {
			xmError = error instanceof Error ? error.message : String(error);
		}
	}

	function resetForm() {
		setEditingId(null);
		setForm(emptyForm);
		setFormError(null);
		setTestResult(null);
	}

	function startNewCamera() {
		resetForm();
		setImportOpen(false);
		window.setTimeout(() => nameInputRef.current?.focus(), 0);
	}

	async function handleEdit(id: string) {
		setFormError(null);
		setTestResult(null);
		try {
			const fields = await window.myLocalCam.cameras.getEditable(id);
			setEditingId(id);
			setForm({ ...fields, password: "" });
		} catch (error) {
			setFormError(error instanceof Error ? error.message : String(error));
		}
	}

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		setSaving(true);
		setFormError(null);
		try {
			const result = editingId
				? await window.myLocalCam.cameras.update(editingId, form)
				: await window.myLocalCam.cameras.create(form);
			if (!accept(result)) return;
			setWarning(
				testResult && !testResult.ok
					? "Cadastro salvo. Há falhas no último teste.\n" + testResult.message
					: "",
			);
			resetForm();
			await refresh();
		} catch (error) {
			setFormError(error instanceof Error ? error.message : String(error));
		} finally {
			setSaving(false);
		}
	}

	async function handleTest() {
		setTesting(true);
		setTestResult(null);
		try {
			const result = await window.myLocalCam.cameras.test(form, editingId ?? undefined);
			setTestResult({ ok: result.ok, message: result.message });
		} catch (error) {
			setTestResult({
				ok: false,
				message: error instanceof Error ? error.message : String(error),
			});
		} finally {
			setTesting(false);
		}
	}

	function accept(result: CameraMutation) {
		if (result.state === "rejected") {
			setFormError(result.message);
			return false;
		}
		setPending(result.state === "pending");
		return true;
	}

	async function changeCamera(id: string, action: "remove" | "reconnect") {
		setSaving(true);
		setFormError(null);
		try {
			const result = await window.myLocalCam.cameras[action](id);
			if (!accept(result)) return;
			if (editingId === id && action === "remove") resetForm();
			await refresh();
		} catch {
			setFormError("Não foi possível atualizar as câmeras.");
		} finally {
			setSaving(false);
		}
	}

	async function retrySync() {
		setSaving(true);
		try {
			setPending(!(await window.myLocalCam.cameras.sync()));
			await refresh();
		} catch {
			setPending(true);
		} finally {
			setSaving(false);
		}
	}

	async function handleImport() {
		setImportMessage(null);
		setImporting(true);
		try {
			const result = await window.myLocalCam.cameras.importJson(importText);
			const errorsSuffix =
				result.errors.length > 0
					? ` Erros: ${result.errors.map((error) => `${error.name}: ${error.message}`).join("; ")}`
					: "";
			setImportMessage(
				`${result.imported} câmera(s) importada(s), ${result.skipped} ignorada(s).${errorsSuffix}`,
			);
			if (result.imported) setPending(Boolean(result.pending));
			setImportText("");
			await refresh();
		} catch (error) {
			setImportMessage(error instanceof Error ? error.message : String(error));
		} finally {
			setImporting(false);
		}
	}

	const onlineCount = cameras.filter((c) => cameraStatuses[c.id]?.status === "online").length;
	const editingCamera = cameras.find((c) => c.id === editingId) ?? null;
	const editingOnline = editingId ? cameraStatuses[editingId]?.status === "online" : false;

	const fieldClasses =
		"w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none scroll-mb-24";

	return (
		<div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8 text-zinc-100">
			<header>
				<div className="eyebrow">Dispositivos</div>
				<div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<h1 className="text-3xl font-bold tracking-tight text-zinc-100">Câmeras</h1>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => setImportOpen((open) => !open)}
							className="settings-secondary flex items-center gap-1.5"
						>
							<Upload className="h-3.5 w-3.5" />
							Importar JSON
						</button>
						<button
							type="button"
							onClick={startNewCamera}
							className="settings-primary flex items-center gap-1.5"
						>
							<Plus className="h-3.5 w-3.5" />
							Nova câmera
						</button>
					</div>
				</div>
				<p className="mt-1.5 text-sm text-zinc-400">
					Cadastre e teste câmeras ONVIF, RTSP e XMEye.
				</p>
			</header>

			{warning && (
				<p
					role="status"
					className="whitespace-pre-line rounded-xl border border-amber-800/80 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-300"
				>
					{warning}
				</p>
			)}
			{pending && (
				<div
					role="status"
					className="rounded-xl border border-amber-800/80 bg-amber-950/30 px-4 py-3 text-sm text-amber-300"
				>
					Alterações salvas. Sincronização de vídeo pendente.{" "}
					<button
						type="button"
						disabled={saving}
						onClick={() => void retrySync()}
						className="font-medium underline"
					>
						Tentar sincronizar
					</button>
				</div>
			)}

			{importOpen && (
				<section className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-5">
					<div className="mb-3 flex items-center justify-between">
						<div>
							<div className="eyebrow">Importação em lote</div>
							<h2 className="mt-0.5 text-sm font-semibold text-zinc-100">
								Importar JSON de câmeras
							</h2>
						</div>
						<button
							type="button"
							onClick={() => setImportOpen(false)}
							className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-100"
						>
							<X className="h-4 w-4" />
						</button>
					</div>
					<textarea
						value={importText}
						onChange={(event) => setImportText(event.target.value)}
						rows={6}
						placeholder="Cole aqui o array JSON de câmeras…"
						className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
					/>
					<div className="mt-3 flex items-center gap-3">
						<button
							type="button"
							onClick={() => void handleImport()}
							disabled={importing || !importText.trim()}
							className="settings-primary"
						>
							{importing ? "Importando…" : "Importar"}
						</button>
						{importMessage && <p className="text-xs text-zinc-400">{importMessage}</p>}
					</div>
				</section>
			)}

			<div className="grid gap-6 lg:grid-cols-[280px_1fr]">
				<aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-8 lg:max-h-[calc(100vh-7rem)] lg:self-start">
					<div className="flex items-center justify-between px-1">
						<span className="eyebrow">Cadastradas</span>
						<span className="font-mono text-[11px] text-zinc-500">
							{onlineCount} de {cameras.length} no ar
						</span>
					</div>

					<ul className="grid max-h-40 min-h-0 grid-cols-2 gap-1.5 overflow-y-auto md:grid-cols-3 lg:flex lg:max-h-none lg:flex-col">
						{cameras.map((camera, index) => {
							const active = editingId === camera.id;
							const status = cameraStatuses[camera.id]?.status;
							const online = status === "online";
							return (
								<li key={camera.id}>
									<button
										type="button"
										disabled={saving || testing}
										onClick={() => void handleEdit(camera.id)}
										className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2 text-left lg:py-3 transition-colors ${
											active
												? "border-zinc-400 bg-zinc-900/70"
												: "border-transparent bg-transparent hover:border-zinc-800 hover:bg-zinc-900/40"
										}`}
									>
										<span
											className={`h-2 w-2 shrink-0 rounded-full ${
												online ? "bg-zinc-100" : "border border-zinc-500"
											}`}
										/>
										<div className="min-w-0 flex-1">
											<div className="truncate text-sm font-medium text-zinc-100">
												{camera.name}
											</div>
											<div className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
												Canal {String(index + 1).padStart(2, "0")}
												{camera.onvif ? " · ONVIF" : ""}
											</div>
										</div>
										<ChevronRight className="h-4 w-4 shrink-0 text-zinc-600" />
									</button>
								</li>
							);
						})}
						{cameras.length === 0 && (
							<li className="col-span-full rounded-2xl border border-dashed border-zinc-800 px-4 py-6 text-center text-xs text-zinc-500">
								Nenhuma câmera cadastrada ainda.
							</li>
						)}
					</ul>

					{!editingId && (
						<p className="px-1 pt-1 text-[11px] leading-relaxed text-zinc-500">
							Câmeras novas entram como{" "}
							<span className="font-medium text-zinc-300">sem sinal</span> até a primeira conexão.
							Use o editor de layout para organizá-las na grade.
						</p>
					)}
				</aside>

				<section className="min-w-0 rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-6">
					<div className="mb-6 flex flex-wrap items-start justify-between gap-3">
						<div>
							<div className="eyebrow">{editingId ? "Editando" : "Novo dispositivo"}</div>
							<h2 className="mt-1 text-2xl font-bold tracking-tight text-zinc-100">
								{editingCamera?.name ?? (editingId ? "Câmera" : "Nova câmera")}
							</h2>
						</div>

						{editingId && (
							<div className="flex items-center gap-2">
								<span className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-200">
									<span
										className={`h-1.5 w-1.5 rounded-full ${
											editingOnline ? "bg-zinc-100" : "border border-zinc-500"
										}`}
									/>
									{editingOnline ? "Ao vivo" : "Sem sinal"}
								</span>
								<button
									type="button"
									disabled={saving || testing}
									title="Reconectar"
									onClick={() => void changeCamera(editingId, "reconnect")}
									className="rounded-full border border-zinc-800 p-2 text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
								>
									<RefreshCw className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									disabled={saving || testing}
									title="Remover"
									onClick={() => void changeCamera(editingId, "remove")}
									className="rounded-full border border-zinc-800 p-2 text-zinc-400 transition-colors hover:border-red-900 hover:bg-red-950/30 hover:text-red-400"
								>
									<Trash2 className="h-3.5 w-3.5" />
								</button>
							</div>
						)}
					</div>

					<form onSubmit={handleSubmit} onChange={() => setTestResult(null)}>
						<fieldset disabled={saving || testing} className="flex flex-col gap-6">
							<div className="space-y-3">
								<div className="flex items-center gap-3">
									<span className="eyebrow">Identificação</span>
									<span className="h-px flex-1 bg-zinc-800/80" />
								</div>
								<div>
									<label
										htmlFor="camera-name"
										className="mb-1.5 block text-xs font-medium text-zinc-300"
									>
										Nome
									</label>
									<input
										id="camera-name"
										ref={nameInputRef}
										required
										placeholder="Ex.: Garagem"
										value={form.name}
										onChange={(event) => setForm({ ...form, name: event.target.value })}
										className={fieldClasses}
									/>
								</div>
							</div>

							<div className="space-y-4">
								<div className="flex items-center gap-3">
									<span className="eyebrow">Conexão</span>
									<span className="h-px flex-1 bg-zinc-800/80" />
								</div>

								<div>
									<label
										htmlFor="camera-xaddrs"
										className="mb-1.5 block text-xs font-medium text-zinc-300"
									>
										Endereço ONVIF ou XMEye
									</label>
									<input
										id="camera-xaddrs"
										placeholder="http://… ou xm://… (opcional para RTSP)"
										value={form.xaddrs}
										onChange={(event) =>
											setForm({
												...form,
												xaddrs: event.target.value,
												authorizedRtspHost: "",
											})
										}
										className={`${fieldClasses} font-mono`}
									/>
									<p className="mt-1.5 text-[11px] text-zinc-500">
										Aceita endereço ONVIF, xm:// ou deixe em branco se informar URLs RTSP.
									</p>
								</div>

								{!editingId && (
									<div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4">
										<div className="flex flex-wrap items-center justify-between gap-3">
											<div>
												<div className="text-xs font-medium text-zinc-200">
													Busca na rede local
												</div>
												<p className="mt-0.5 text-[11px] text-zinc-500">
													Encontra câmeras ONVIF no mesmo Wi-Fi ou cabo.
												</p>
											</div>
											<button
												type="button"
												disabled={saving || testing}
												onClick={() => void discovery()}
												className="settings-secondary flex items-center gap-1.5"
											>
												<Radar className={`h-3.5 w-3.5 ${discovering ? "animate-pulse" : ""}`} />
												{discovering ? "Cancelar busca" : "Buscar câmeras"}
											</button>
										</div>
										{discoveryMessage && (
											<p role="status" className="mt-2.5 text-xs text-zinc-400">
												{discoveryMessage}
											</p>
										)}
										{found.length > 0 && (
											<ul className="mt-2.5 flex flex-col gap-1">
												{found.map((address) => (
													<li key={address}>
														<button
															type="button"
															disabled={saving || testing}
															className="w-full break-all rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-left font-mono text-xs text-zinc-200 transition-colors hover:border-zinc-600"
															onClick={() => {
																resetForm();
																setForm({
																	...emptyForm,
																	xaddrs: address,
																	name: new URL(address).hostname,
																});
																setFound([]);
																setDiscoveryMessage("");
															}}
														>
															{address}
														</button>
													</li>
												))}
											</ul>
										)}
									</div>
								)}

								<div className="grid gap-3 sm:grid-cols-2">
									<div>
										<label
											htmlFor="camera-user"
											className="mb-1.5 block text-xs font-medium text-zinc-300"
										>
											Usuário
										</label>
										<input
											id="camera-user"
											placeholder="admin"
											value={form.username}
											onChange={(event) => setForm({ ...form, username: event.target.value })}
											className={fieldClasses}
										/>
									</div>
									<div>
										<label
											htmlFor="camera-pass"
											className="mb-1.5 block text-xs font-medium text-zinc-300"
										>
											Senha
										</label>
										<input
											id="camera-pass"
											placeholder={editingId ? "Deixe em branco para manter" : "Senha"}
											type="password"
											value={form.password}
											onChange={(event) => setForm({ ...form, password: event.target.value })}
											className={fieldClasses}
										/>
									</div>
								</div>

								{!form.lowQualityUrl &&
									!form.highQualityUrl &&
									/^https?:\/\//i.test(form.xaddrs) && (
										<details className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 px-3.5 py-2.5 text-xs text-zinc-400">
											<summary className="cursor-pointer select-none font-medium text-zinc-300">
												Autorizar outro host RTSP indicado pelo ONVIF
											</summary>
											<p className="my-2 text-[11px] leading-relaxed">
												Digite apenas um host que você verificou. Ele poderá receber a senha da
												câmera.
											</p>
											<input
												className={fieldClasses}
												placeholder="Host RTSP autorizado (opcional)"
												value={form.authorizedRtspHost ?? ""}
												onChange={(event) =>
													setForm({
														...form,
														authorizedRtspHost: event.target.value,
													})
												}
											/>
										</details>
									)}
							</div>

							<div className="space-y-3">
								<div className="flex items-center gap-3">
									<span className="eyebrow">Qualidade</span>
									<span className="h-px flex-1 bg-zinc-800/80" />
								</div>

								{isXmEye ? (
									<div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 text-xs text-zinc-300">
										{xmAddress ? (
											<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono">
												<dt className="text-zinc-500">Tipo</dt>
												<dd>XMEye / DVR-IP</dd>
												<dt className="text-zinc-500">DVR</dt>
												<dd>
													{xmAddress.host}:{xmAddress.port}
												</dd>
												<dt className="text-zinc-500">Canal</dt>
												<dd>{xmAddress.channel}</dd>
												<dt className="text-zinc-500">Qualidade</dt>
												<dd>Automática pelo DVR</dd>
											</dl>
										) : (
											<p className="whitespace-pre-line text-red-400">{xmError}</p>
										)}
									</div>
								) : (
									<div className="flex flex-col gap-3">
										<div>
											<label
												htmlFor="camera-low"
												className="mb-1.5 block text-xs font-medium text-zinc-300"
											>
												URL de baixa qualidade
											</label>
											<input
												id="camera-low"
												placeholder="rtsp://…"
												value={form.lowQualityUrl}
												onChange={(event) =>
													setForm({ ...form, lowQualityUrl: event.target.value })
												}
												className={`${fieldClasses} font-mono text-xs`}
											/>
										</div>
										<div>
											<label
												htmlFor="camera-high"
												className="mb-1.5 block text-xs font-medium text-zinc-300"
											>
												URL de alta qualidade
											</label>
											<input
												id="camera-high"
												placeholder="rtsp://…"
												value={form.highQualityUrl}
												onChange={(event) =>
													setForm({ ...form, highQualityUrl: event.target.value })
												}
												className={`${fieldClasses} font-mono text-xs`}
											/>
										</div>
									</div>
								)}
							</div>

							{/* Stays in view on short windows, so results show up next to the buttons. */}
							<div className="sticky bottom-0 -mx-6 -mb-6 flex flex-wrap items-center gap-2.5 rounded-b-2xl border-t border-zinc-800/80 bg-zinc-950 px-6 py-4">
								{formError && <p role="alert" className="w-full text-xs text-red-400">{formError}</p>}
								{testResult && (
									<p
										role="status"
									className={`max-h-28 w-full overflow-y-auto whitespace-pre-line rounded-xl border p-3 text-xs ${
											testResult.ok
												? "border-emerald-800/80 bg-emerald-950/30 text-emerald-300"
												: "border-red-800/80 bg-red-950/30 text-red-300"
										}`}
									>
										{testResult.message}
									</p>
								)}
								<button type="submit" disabled={saving} className="settings-primary">
									{saving ? "Salvando…" : editingId ? "Salvar alterações" : "Adicionar câmera"}
								</button>
								<button
									type="button"
									onClick={() => void handleTest()}
									disabled={testing || !(form.xaddrs || form.lowQualityUrl || form.highQualityUrl)}
									className="settings-secondary flex items-center gap-1.5"
								>
									<PlugZap className="h-3.5 w-3.5" />
									{testing ? "Testando…" : "Testar conexão"}
								</button>
								{editingId && (
									<button
										disabled={saving || testing}
										type="button"
										onClick={resetForm}
										className="ml-auto rounded-full px-3 py-1.5 text-xs text-zinc-500 transition-colors hover:text-zinc-200"
									>
										Cancelar edição
									</button>
								)}
							</div>
						</fieldset>
					</form>
				</section>
			</div>
		</div>
	);
}
