import { t } from "@shared/i18n";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
	HardDrive,
	Pause,
	Play,
	PlugZap,
	Plus,
	Radar,
	RefreshCw,
	Trash2,
	Upload,
} from "lucide-react";
import type { CameraInput, CameraMutation, CameraTestResult, FoundDevice, UsbCaptureStatus } from "@shared/camera.types";
import { isTapoAddress, parseTapoAddress } from "@shared/tapo";
import { isUsbAddress, parseUsbAddress } from "@shared/usb";
import { isXmAddress, parseXmAddress } from "@shared/xmeye";
import { BrandAddress } from "../components/BrandAddress";
import { CameraList } from "../components/CameraList";
import { DvrChannels, type DvrStart } from "../components/DvrChannels";
import { FindCamera } from "../components/FindCamera";
import { FoundDevices } from "../components/FoundDevices";
import { ShowInLayout } from "../components/ShowInLayout";
import { TestPictures } from "../components/TestPictures";
import { ImportCameras } from "../components/ImportCameras";
import type { OfferUndo } from "../components/UndoNotice";
import { type CameraSignal, type SignalCount, signalLabels } from "../lib/cameraSignal";
import { hasUnsaved, isChanged, useUnsaved } from "../lib/unsaved";
import type { useCameras } from "../stores/cameraStore";
import type { useChecks } from "../stores/checkStore";

interface CamerasPageProps {
	camerasState: ReturnType<typeof useCameras>;
	signals: Record<string, CameraSignal>;
	count: SignalCount;
	checks: ReturnType<typeof useChecks>;
	/** Asks before losing what was typed. */
	confirmDiscard: () => Promise<boolean>;
	onRemoved: OfferUndo;
	/** Camera whose problem brought the user here: a refused password, or a new IP to look for. */
	cameraToEdit: { id: string; find: boolean } | null;
	onEditOpened: () => void;
	/** Came from the empty screen to look for cameras. */
	searchOnOpen: boolean;
	onSearchStarted: () => void;
	/** Name of the layout new cameras can go to. */
	layoutName: string;
	/** With `newLayout`, creates a layout with that name instead of using the current one. */
	onShow: (cameraIds: string[], newLayout?: string) => Promise<void>;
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

function hostOf(address: string) {
	try {
		return new URL(address).hostname;
	} catch {
		return "";
	}
}

export function CamerasPage({
	camerasState,
	signals,
	count,
	checks,
	confirmDiscard,
	onRemoved,
	cameraToEdit,
	onEditOpened,
	searchOnOpen,
	onSearchStarted,
	layoutName,
	onShow,
}: CamerasPageProps) {
	const { cameras, refresh } = camerasState;
	const [form, setForm] = useState<CameraInput>(emptyForm);
	const [savedForm, setSavedForm] = useState<CameraInput>(emptyForm);
	const changed = isChanged(form, savedForm);
	useUnsaved(changed);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);

	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<Pick<CameraTestResult, "ok" | "message" | "low" | "high" | "same"> | null>(null);

	const [importOpen, setImportOpen] = useState(false);
	const [dvrOpen, setDvrOpen] = useState(false);
	const [dvrStart, setDvrStart] = useState<DvrStart | null>(null);
	/** Camera the user asked to look for. Its panel stays until another form opens. */
	const [findNow, setFindNow] = useState<string | null>(null);

	const [pending, setPending] = useState(false);
	const [discovering, setDiscovering] = useState(false);
	const [found, setFound] = useState<FoundDevice[] | null>(null);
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
		setFound(null);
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
		} catch {
			if (id === discoveryId.current)
				setDiscoveryMessage(t("Não foi possível procurar. Confira se o computador está conectado à rede."));
		} finally {
			if (id === discoveryId.current) setDiscovering(false);
		}
	}

	const startSearch = useRef(discovery);
	startSearch.current = discovery;
	useEffect(() => {
		if (!searchOnOpen) return;
		onSearchStarted();
		void startSearch.current();
	}, [searchOnOpen, onSearchStarted]);

	const [showInLayout, setShowInLayout] = useState(true);
	/** The cameras are already saved: a failure here only asks the user to place them by hand. */
	async function show(ids: string[], wanted = showInLayout, newLayout?: string) {
		if (!wanted || !ids.length) return true;
		return onShow(ids, newLayout).then(
			() => true,
			() => false,
		);
	}
	const notShown = t("Cadastro salvo, mas não foi possível mostrar no layout. Use Editar layout.");

	const [warning, setWarning] = useState("");
	const [notice, setNotice] = useState("");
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

	const isTapo = isTapoAddress(form.xaddrs);
	let tapoAddress: { host: string; port?: number } | null = null;
	let tapoError: string | null = null;
	if (isTapo) {
		try {
			tapoAddress = parseTapoAddress(form.xaddrs);
		} catch (error) {
			tapoError = error instanceof Error ? error.message : String(error);
		}
	}

	const isUsb = isUsbAddress(form.xaddrs);
	let usbAddress: { index: number } | null = null;
	let usbError: string | null = null;
	if (isUsb) {
		try {
			usbAddress = parseUsbAddress(form.xaddrs);
		} catch (error) {
			usbError = error instanceof Error ? error.message : String(error);
		}
	}

	const [usbStatus, setUsbStatus] = useState<UsbCaptureStatus | null>(null);
	const [usbChecking, setUsbChecking] = useState(false);
	useEffect(() => {
		if (!isUsb) return;
		let active = true;
		void window.myLocalCam.cameras
			.usbCaptureStatus()
			.then((status) => {
				if (active) setUsbStatus(status);
			})
			.catch(() => {
				if (active) setUsbStatus(null);
			});
		return () => {
			active = false;
		};
	}, [isUsb]);

	async function recheckFfmpeg() {
		setUsbChecking(true);
		try {
			const status = await window.myLocalCam.cameras.usbCaptureStatus(true);
			setUsbStatus(status);
			await refresh();
		} finally {
			setUsbChecking(false);
		}
	}

	/** Another camera on the form starts the brand helper over. */
	const [formKey, setFormKey] = useState(0);
	function resetForm() {
		setFormKey((key) => key + 1);
		setEditingId(null);
		setForm(emptyForm);
		setSavedForm(emptyForm);
		setFormError(null);
		setTestResult(null);
		setFindNow(null);
	}

	async function startNewCamera() {
		if (hasUnsaved() && !(await confirmDiscard())) return;
		resetForm();
		setImportOpen(false);
		setDvrOpen(false);
		window.setTimeout(() => nameInputRef.current?.focus(), 0);
	}

	async function toggleSection(section: "import" | "dvr") {
		const open = section === "import" ? importOpen : dvrOpen;
		if ((importOpen || dvrOpen) && hasUnsaved() && !(await confirmDiscard())) return;
		setImportOpen(section === "import" && !open);
		setDvrStart(null);
		setDvrOpen(section === "dvr" && !open);
	}

	async function choose(device: FoundDevice) {
		if (hasUnsaved() && !(await confirmDiscard())) return;
		resetForm();
		setFound(null);
		setImportOpen(false);
		// The first channel alone would leave out the rest of the recorder.
		if (device.kind === "xm" && device.channels !== 1) {
			setDvrStart({ kind: "xm", address: device.address, name: device.name, channels: device.channels });
			setDvrOpen(true);
			return;
		}
		setDvrOpen(false);
		setForm({ ...emptyForm, xaddrs: device.address, name: device.name ?? device.host });
	}

	async function handleEdit(id: string) {
		if (changed && !(await confirmDiscard())) return;
		setFormError(null);
		setTestResult(null);
		setFindNow(null);
		try {
			const fields = await window.myLocalCam.cameras.getEditable(id);
			setEditingId(id);
			setFormKey((key) => key + 1);
			setForm({ ...fields, password: "" });
			setSavedForm({ ...fields, password: "" });
		} catch (error) {
			setFormError(error instanceof Error ? error.message : String(error));
		}
	}

	const passwordRef = useRef<HTMLInputElement>(null);
	const openEdit = useRef(handleEdit);
	openEdit.current = handleEdit;
	useEffect(() => {
		if (!cameraToEdit) return;
		onEditOpened();
		const { id, find } = cameraToEdit;
		void openEdit.current(id).then(() => {
			if (find) setFindNow(id);
			else passwordRef.current?.focus();
		});
	}, [cameraToEdit, onEditOpened]);

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		setSaving(true);
		setFormError(null);
		try {
			const result = editingId
				? await window.myLocalCam.cameras.update(editingId, form)
				: await window.myLocalCam.cameras.create(form);
			if (!accept(result)) return;
			const shown = editingId || result.state === "rejected" || (await show([result.id]));
			const others = result.state === "rejected" ? 0 : (result.alsoUpdated ?? 0);
			setNotice(
				others
					? t("Senha atualizada também em {0} {1} do mesmo aparelho.", others, others === 1 ? t("câmera") : t("câmeras"))
					: "",
			);
			setWarning(
				testResult && !testResult.ok
					? `${t("Cadastro salvo. Há falhas no último teste.")}\n` + testResult.message
					: shown
						? ""
						: notShown,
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
			const result = await window.myLocalCam.cameras.test(
				// The picture often comes before the name.
				{ ...form, name: form.name.trim() || t("Teste") },
				editingId ?? undefined,
			);
			setTestResult(result);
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

	async function changeEnabled(id: string, enabled: boolean) {
		setSaving(true);
		setFormError(null);
		try {
			if (!accept(await window.myLocalCam.cameras.setEnabled(id, enabled))) return;
			// The form also carries this field, and saving it must not undo the pause.
			setForm((current) => ({ ...current, enabled }));
			setSavedForm((current) => ({ ...current, enabled }));
			await refresh();
		} catch {
			setFormError(enabled ? t("Não foi possível ativar a câmera.") : t("Não foi possível pausar a câmera."));
		} finally {
			setSaving(false);
		}
	}

	async function changeCamera(id: string, action: "remove" | "reconnect") {
		setSaving(true);
		setFormError(null);
		try {
			const result = await window.myLocalCam.cameras[action](id);
			if (!accept(result)) return;
			if (action === "remove") {
				onRemoved({ kind: "camera", id, name: cameras.find((c) => c.id === id)?.name ?? "" });
				if (editingId === id) resetForm();
			}
			await refresh();
		} catch {
			setFormError(t("Não foi possível atualizar as câmeras."));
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

	// By itself on opening, and again for what changed after saving. It waits its turn in the same line as a save.
	const { run: runChecks, stop: stopChecks } = checks;
	const free = cameras.length > 0 && !saving && !testing;
	useEffect(() => {
		if (!free) return;
		void runChecks(false);
		return stopChecks;
	}, [free, runChecks, stopChecks]);

	const editingCamera = cameras.find((c) => c.id === editingId) ?? null;
	const editingSignal = (editingId && signals[editingId]) || "unverified";
	const editingCheck = editingCamera ? checks.resultOf(editingCamera) : undefined;

	const fieldClasses =
		"w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none scroll-mb-24";

	return (
		<div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8 text-zinc-100">
			<header>
				<div className="eyebrow">{t("Dispositivos")}</div>
				<div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<h1 className="text-3xl font-bold tracking-tight text-zinc-100">{t("Câmeras")}</h1>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => void toggleSection("dvr")}
							className="settings-secondary flex items-center gap-1.5"
						>
							<HardDrive className="h-3.5 w-3.5" />
							{t("Adicionar DVR")}
						</button>
						<button
							type="button"
							onClick={() => void toggleSection("import")}
							className="settings-secondary flex items-center gap-1.5"
						>
							<Upload className="h-3.5 w-3.5" />
							{t("Importar JSON")}
						</button>
						<button
							type="button"
							onClick={() => void startNewCamera()}
							className="settings-primary flex items-center gap-1.5"
						>
							<Plus className="h-3.5 w-3.5" />
							{t("Nova câmera")}
						</button>
					</div>
				</div>
				<p className="mt-1.5 text-sm text-zinc-400">
					{t("Cadastre e teste câmeras ONVIF, RTSP, HTTP/MJPEG, XMEye, Tapo e Webcam USB.")}
				</p>
			</header>

			{notice && (
				<p
					role="status"
					className="rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-2.5 text-xs text-zinc-300"
				>
					{notice}
				</p>
			)}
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
					{t("Alterações salvas. Sincronização de vídeo pendente.")}{" "}
					<button
						type="button"
						disabled={saving}
						onClick={() => void retrySync()}
						className="font-medium underline"
					>
						{t("Tentar sincronizar")}
					</button>
				</div>
			)}

			{importOpen && (
				<ImportCameras
					onClose={() => setImportOpen(false)}
					onImported={async (result) => {
						if (result.imported) setPending(Boolean(result.pending));
						setWarning((await show(result.ids)) ? "" : notShown);
						await refresh();
					}}
				>
					<ShowInLayout checked={showInLayout} layoutName={layoutName} onChange={setShowInLayout} />
				</ImportCameras>
			)}

			{dvrOpen && (
				<DvrChannels
					key={dvrStart?.address}
					start={dvrStart}
					layoutName={layoutName}
					fieldClasses={fieldClasses}
					onClose={() => setDvrOpen(false)}
					onSaved={async (result, destination, dvrName) => {
						if (result.imported) setPending(Boolean(result.pending));
						const shown = await show(
							result.ids,
							destination !== "none",
							destination === "new" ? dvrName : undefined,
						);
						setWarning(shown ? "" : notShown);
						await refresh();
					}}
				/>
			)}

			<div className="grid gap-6 lg:grid-cols-[280px_1fr]">
				<aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-8 lg:max-h-[calc(100vh-7rem)] lg:self-start">
					<div className="flex items-center justify-between px-1">
						<span className="eyebrow">{t("Cadastradas")}</span>
						<span className="font-mono text-xs text-zinc-400">
							{count.total > 0 && count.unverified === count.total
								? t("Não verificadas")
								: t("{0} de {1} no ar", count.online, count.total)}
						</span>
					</div>

					{cameras.length > 0 && (
						<button
							type="button"
							disabled={checks.checking || saving || testing}
							onClick={() => void checks.run(true)}
							className="settings-secondary flex items-center justify-center gap-1.5"
						>
							<RefreshCw className={`h-3.5 w-3.5 ${checks.checking ? "animate-spin motion-reduce:animate-none" : ""}`} />
							{checks.checking ? t("Verificando…") : t("Verificar agora")}
						</button>
					)}
					{checks.error && (
						<p role="alert" className="px-1 text-xs text-red-400">
							{checks.error}
						</p>
					)}

					<CameraList
						cameras={cameras}
						signals={signals}
						editingId={editingId}
						disabled={saving || testing}
						onEdit={(id) => void handleEdit(id)}
						onReorder={camerasState.reorder}
					/>

					{!editingId && (
						<p className="px-1 pt-1 text-xs leading-relaxed text-zinc-400">
							{t("As câmeras são verificadas ao abrir esta tela. Use o editor de layout para organizá-las na grade.")}
						</p>
					)}
				</aside>

				<section className="min-w-0 rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-6">
					<div className="mb-6 flex flex-wrap items-start justify-between gap-3">
						<div>
							<div className="eyebrow">{editingId ? t("Editando") : t("Novo dispositivo")}</div>
							<h2 className="mt-1 text-2xl font-bold tracking-tight text-zinc-100">
								{editingCamera?.name ?? (editingId ? t("Câmera") : t("Nova câmera"))}
							</h2>
						</div>

						{editingId && (
							<div className="flex items-center gap-2">
								<span
									title={editingCheck && !editingCheck.ok ? t("Última verificação: {0}", editingCheck.message) : undefined}
									className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 font-mono text-xs uppercase tracking-[0.14em] text-zinc-200"
								>
									<span
										className={`h-1.5 w-1.5 rounded-full ${
											editingSignal === "online" ? "bg-zinc-100" : "border border-zinc-500"
										}`}
									/>
									{signalLabels[editingSignal]}
								</span>
								{editingCamera && (
									<button
										type="button"
										disabled={saving || testing}
										title={
											editingCamera.enabled
												? t("Fecha a conexão em todas as telas, sem apagar o cadastro")
												: undefined
										}
										onClick={() => void changeEnabled(editingId, !editingCamera.enabled)}
										className="settings-secondary flex items-center gap-1.5"
									>
										{editingCamera.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
										{editingCamera.enabled ? t("Pausar") : t("Ativar")}
									</button>
								)}
								<button
									type="button"
									disabled={saving || testing || !editingCamera?.enabled}
									title={t("Reconectar")}
									onClick={() => void changeCamera(editingId, "reconnect")}
									className="rounded-full border border-zinc-800 p-2 text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
								>
									<RefreshCw className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									disabled={saving || testing}
									title={t("Remover")}
									onClick={() => void changeCamera(editingId, "remove")}
									className="rounded-full border border-zinc-800 p-2 text-zinc-400 transition-colors hover:border-red-900 hover:bg-red-950/30 hover:text-red-400"
								>
									<Trash2 className="h-3.5 w-3.5" />
								</button>
							</div>
						)}
					</div>

					{editingCamera?.findable && editingCamera.enabled && (editingSignal === "offline" || findNow === editingId) && (
						<FindCamera
							key={editingCamera.id}
							camera={editingCamera}
							startNow={findNow === editingId}
							onMoved={async (result) => {
								if (!accept(result) || result.state === "rejected") return;
								const others = result.alsoUpdated ?? 0;
								setWarning("");
								setNotice(
									others
										? t("Endereço trocado nesta e em {0} {1} do mesmo aparelho.", others, others === 1 ? t("outra câmera") : t("outras câmeras"))
										: t("Endereço trocado."),
								);
								resetForm();
								await refresh();
							}}
						/>
					)}

					<form onSubmit={handleSubmit} onChange={() => setTestResult(null)}>
						<fieldset disabled={saving || testing} className="flex flex-col gap-6">
							<div className="space-y-3">
								<div className="flex items-center gap-3">
									<span className="eyebrow">{t("Identificação")}</span>
									<span className="h-px flex-1 bg-zinc-800/80" />
								</div>
								<div>
									<label
										htmlFor="camera-name"
										className="mb-1.5 block text-xs font-medium text-zinc-300"
									>
										{t("Nome")}
									</label>
									<input
										id="camera-name"
										ref={nameInputRef}
										required
										placeholder={t("Ex.: Garagem")}
										value={form.name}
										onChange={(event) => setForm({ ...form, name: event.target.value })}
										className={fieldClasses}
									/>
								</div>
							</div>

							<div className="space-y-4">
								<div className="flex items-center gap-3">
									<span className="eyebrow">{t("Conexão")}</span>
									<span className="h-px flex-1 bg-zinc-800/80" />
								</div>

								<div>
									<label
										htmlFor="camera-xaddrs"
										className="mb-1.5 block text-xs font-medium text-zinc-300"
									>
										{t("Endereço ONVIF, XMEye, Tapo ou Webcam USB")}
									</label>
									<input
										id="camera-xaddrs"
										placeholder={t("http://…, xm://…, tapo://… ou usb://0")}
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
									<p className="mt-1.5 text-xs text-zinc-400">
										{t("Aceita ONVIF, xm://, tapo://, usb:// ou deixe em branco para URLs RTSP/HTTP.")}
									</p>
								</div>

								{!editingId && (
									<div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4">
										<div className="flex flex-wrap items-center justify-between gap-3">
											<div>
												<div className="text-xs font-medium text-zinc-200">
													{t("Busca na rede local")}
												</div>
												<p className="mt-0.5 text-xs text-zinc-400">
													{t("Encontra câmeras ONVIF e aparelhos XMEye em todas as redes deste computador.")}
												</p>
											</div>
											<button
												type="button"
												disabled={saving || testing}
												onClick={() => void discovery()}
												className="settings-secondary flex items-center gap-1.5"
											>
												<Radar className={`h-3.5 w-3.5 ${discovering ? "animate-pulse" : ""}`} />
												{discovering ? t("Cancelar busca") : t("Buscar câmeras")}
											</button>
										</div>
										{discoveryMessage && (
											<p role="status" className="mt-2.5 text-xs text-zinc-400">
												{discoveryMessage}
											</p>
										)}
										{found && (
											<FoundDevices devices={found} disabled={saving || testing} onChoose={(device) => void choose(device)} />
										)}
									</div>
								)}

								<div className="grid gap-3 sm:grid-cols-2">
									<div>
										<label
											htmlFor="camera-user"
											className="mb-1.5 block text-xs font-medium text-zinc-300"
										>
											{t("Usuário")}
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
											{t("Senha")}
										</label>
										<input
											id="camera-pass"
											ref={passwordRef}
											placeholder={editingId ? t("Deixe em branco para manter") : t("Senha")}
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
												{t("Autorizar outro host RTSP indicado pelo ONVIF")}
											</summary>
											<p className="my-2 text-xs leading-relaxed">
												{t("Digite apenas um host que você verificou. Ele poderá receber a senha da câmera.")}
											</p>
											<input
												className={fieldClasses}
												placeholder={t("Host RTSP autorizado (opcional)")}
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
									<span className="eyebrow">{t("Qualidade")}</span>
									<span className="h-px flex-1 bg-zinc-800/80" />
								</div>

								{isXmEye ? (
									<div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 text-xs text-zinc-300">
										{xmAddress ? (
											<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono">
												<dt className="text-zinc-400">{t("Tipo")}</dt>
												<dd>XMEye / DVR-IP</dd>
												<dt className="text-zinc-400">DVR</dt>
												<dd>
													{xmAddress.host}:{xmAddress.port}
												</dd>
												<dt className="text-zinc-400">{t("Canal")}</dt>
												<dd>{xmAddress.channel}</dd>
												<dt className="text-zinc-400">{t("Qualidade")}</dt>
												<dd>{t("Automática pelo DVR")}</dd>
											</dl>
										) : (
											<p className="whitespace-pre-line text-red-400">{xmError}</p>
										)}
									</div>
								) : isTapo ? (
									<div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 text-xs text-zinc-300">
										{tapoAddress ? (
											<div className="space-y-2">
												<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono">
													<dt className="text-zinc-400">{t("Tipo")}</dt>
													<dd>{t("TP-Link Tapo (nativo)")}</dd>
													<dt className="text-zinc-400">{t("Endereço")}</dt>
													<dd>
														{tapoAddress.host}:{tapoAddress.port ?? 443}
													</dd>
													<dt className="text-zinc-400">{t("Qualidade")}</dt>
													<dd>{t("SD (subtype 1) e HD (subtype 0)")}</dd>
												</dl>
												<p className="text-xs leading-relaxed text-zinc-400">
													{t("Usa a senha da conta Tapo (não a conta RTSP da câmera). Deixe Usuário em branco para senha direta, ou use")} <span className="font-mono text-zinc-200">admin</span> {t("com hash MD5/SHA256 maiúsculo em firmwares mais novos.")}
												</p>
											</div>
										) : (
											<p className="whitespace-pre-line text-red-400">{tapoError}</p>
										)}
									</div>
								) : isUsb ? (
									<div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 text-xs text-zinc-300">
										{usbAddress ? (
											<div className="space-y-3">
												<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono">
													<dt className="text-zinc-400">{t("Tipo")}</dt>
													<dd>{t("Webcam USB")}</dd>
													<dt className="text-zinc-400">{t("Dispositivo")}</dt>
													<dd>{usbAddress.index}</dd>
													<dt className="text-zinc-400">{t("Captura")}</dt>
													<dd>
														{usbStatus?.mode === "v4l2"
															? "Nativa (v4l2)"
															: usbStatus?.mode === "ffmpeg"
																? t("FFmpeg do sistema")
																: usbStatus?.mode === "missing"
																	? t("ffmpeg não instalado")
																	: t("Verificando…")}
													</dd>
												</dl>
												{usbStatus?.mode === "missing" && (
													<div
														role="status"
														className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-800/80 bg-amber-950/30 p-3 text-xs text-amber-300"
													>
														<div className="space-y-1">
															<p className="font-semibold">{t("ffmpeg não instalado")}</p>
															<p className="leading-relaxed">
																{t("Instale o FFmpeg (ex.:")}{" "}
																<span className="font-mono">winget install Gyan.FFmpeg</span> {t("no Windows ou pelo gerenciador de pacotes no Linux). Você pode salvar esta webcam agora e ela abrirá assim que o FFmpeg for encontrado.")}
															</p>
														</div>
														<button
															type="button"
															disabled={usbChecking}
															onClick={() => void recheckFfmpeg()}
															className="settings-secondary shrink-0"
														>
															{usbChecking ? t("Verificando…") : t("Verificar novamente")}
														</button>
													</div>
												)}
											</div>
										) : (
											<p className="whitespace-pre-line text-red-400">{usbError}</p>
										)}
									</div>
								) : (
									<div className="flex flex-col gap-3">
										<BrandAddress
											key={formKey}
											suggestedHost={hostOf(form.highQualityUrl || form.lowQualityUrl || form.xaddrs)}
											fieldClasses={fieldClasses}
											onFill={({ high, low }) => {
												setForm({ ...form, highQualityUrl: high, lowQualityUrl: low });
												setTestResult(null);
											}}
										/>
										<div>
											<label
												htmlFor="camera-low"
												className="mb-1.5 block text-xs font-medium text-zinc-300"
											>
												{t("URL de baixa qualidade")}
											</label>
											<input
												id="camera-low"
												placeholder={t("rtsp://… ou http://…")}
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
												{t("URL de alta qualidade")}
											</label>
											<input
												id="camera-high"
												placeholder={t("rtsp://… ou http://…")}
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
								{testResult && <TestPictures result={testResult} />}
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
								{!editingId && (
									<div className="w-full">
										<ShowInLayout checked={showInLayout} layoutName={layoutName} onChange={setShowInLayout} />
									</div>
								)}
								<button type="submit" disabled={saving} className="settings-primary">
									{saving ? t("Salvando…") : editingId ? t("Salvar alterações") : t("Adicionar câmera")}
								</button>
								<button
									type="button"
									onClick={() => void handleTest()}
									disabled={testing || !(form.xaddrs || form.lowQualityUrl || form.highQualityUrl)}
									className="settings-secondary flex items-center gap-1.5"
								>
									<PlugZap className="h-3.5 w-3.5" />
									{testing ? t("Testando…") : t("Testar conexão")}
								</button>
								{editingId && (
									<button
										disabled={saving || testing}
										type="button"
										onClick={resetForm}
										className="ml-auto rounded-full px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:text-zinc-200"
									>
										{t("Cancelar edição")}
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
