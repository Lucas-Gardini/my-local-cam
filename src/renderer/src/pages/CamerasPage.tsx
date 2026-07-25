import { type FormEvent, useState } from "react";
import { Download, Pencil, Plus, PlugZap, RefreshCw, Trash2, Upload, X } from "lucide-react";
import type { CameraInput } from "@shared/camera.types";
import { isXmAddress, parseXmAddress } from "@shared/xmeye";
import type { useCameras } from "../stores/cameraStore";

interface CamerasPageProps {
	camerasState: ReturnType<typeof useCameras>;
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

export function CamerasPage({ camerasState }: CamerasPageProps) {
	const { cameras, refresh } = camerasState;
	const [form, setForm] = useState<CameraInput>(emptyForm);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);

	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

	const [importText, setImportText] = useState("");
	const [importOpen, setImportOpen] = useState(false);
	const [importMessage, setImportMessage] = useState<string | null>(null);

	const [backupBusy, setBackupBusy] = useState(false);
	const [backupMessage, setBackupMessage] = useState<string | null>(null);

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
			if (editingId) {
				await window.myLocalCam.cameras.update(editingId, form);
			} else {
				await window.myLocalCam.cameras.create(form);
			}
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
			const result = await window.myLocalCam.cameras.test(form);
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

	async function handleExportSettings() {
		setBackupBusy(true);
		setBackupMessage(null);
		try {
			const result = await window.myLocalCam.settings.export();
			setBackupMessage(result.ok ? `Configurações exportadas para ${result.path}` : (result.message ?? "Falha ao exportar."));
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : String(error));
		} finally {
			setBackupBusy(false);
		}
	}

	async function handleImportSettings() {
		setBackupBusy(true);
		setBackupMessage(null);
		try {
			const result = await window.myLocalCam.settings.import();
			if (result.ok) {
				// Cameras, layouts and the selected layout were all replaced —
				// reloading is simpler and safer than patching every store by hand.
				window.location.reload();
				return;
			}
			setBackupMessage(result.message ?? "Falha ao importar.");
		} catch (error) {
			setBackupMessage(error instanceof Error ? error.message : String(error));
		} finally {
			setBackupBusy(false);
		}
	}

	async function handleRemove(id: string) {
		if (editingId === id) resetForm();
		await window.myLocalCam.cameras.remove(id);
		await refresh();
	}

	async function handleReconnect(id: string) {
		await window.myLocalCam.cameras.reconnect(id);
		await refresh();
	}

	async function handleImport() {
		setImportMessage(null);
		try {
			const result = await window.myLocalCam.cameras.importJson(importText);
			const errorsSuffix =
				result.errors.length > 0
					? ` Erros: ${result.errors.map((error) => `${error.name}: ${error.message}`).join("; ")}`
					: "";
			setImportMessage(
				`${result.imported} câmera(s) importada(s), ${result.skipped} ignorada(s).${errorsSuffix}`,
			);
			setImportText("");
			await refresh();
		} catch (error) {
			setImportMessage(error instanceof Error ? error.message : String(error));
		}
	}

	return (
		<div className="mx-auto flex max-w-3xl flex-col gap-6 pb-8 text-zinc-100">
			<section>
				<h2 className="mb-2 text-sm font-semibold text-zinc-300">Câmeras cadastradas</h2>
				<ul className="flex flex-col gap-2">
					{cameras.map((camera) => (
						<li
							key={camera.id}
							className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
								editingId === camera.id
									? "border-zinc-500 bg-zinc-800"
									: "border-zinc-800 bg-zinc-900"
							}`}
						>
							<span className="text-sm">{camera.name}</span>
							<div className="flex items-center gap-1">
								<button
									type="button"
									title="Editar"
									onClick={() => void handleEdit(camera.id)}
									className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
								>
									<Pencil className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									title="Reconectar"
									onClick={() => void handleReconnect(camera.id)}
									className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
								>
									<RefreshCw className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									title="Remover"
									onClick={() => void handleRemove(camera.id)}
									className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
								>
									<Trash2 className="h-3.5 w-3.5" />
								</button>
							</div>
						</li>
					))}
					{cameras.length === 0 && (
						<li className="text-xs text-zinc-500">Nenhuma câmera cadastrada ainda.</li>
					)}
				</ul>
			</section>

			<section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<h2 className="mb-2 text-sm font-semibold text-zinc-300">Backup</h2>
				<p className="mb-2 text-xs text-zinc-500">
					Exporta ou restaura câmeras e layouts. Credenciais continuam criptografadas no arquivo, então só
					funcionam de volta na mesma conta do Windows que gerou o backup.
				</p>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => void handleExportSettings()}
						disabled={backupBusy}
						className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
					>
						<Download className="h-3.5 w-3.5" />
						Exportar configurações
					</button>
					<button
						type="button"
						onClick={() => void handleImportSettings()}
						disabled={backupBusy}
						className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
					>
						<Upload className="h-3.5 w-3.5" />
						Importar configurações
					</button>
				</div>
				{backupMessage && <p className="mt-2 text-xs text-zinc-400">{backupMessage}</p>}
			</section>

			<section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<button
					type="button"
					onClick={() => setImportOpen((open) => !open)}
					className="flex items-center gap-1.5 text-sm font-semibold text-zinc-300"
				>
					<Upload className="h-3.5 w-3.5" />
					Importar JSON de câmeras
				</button>
				{importOpen && (
					<div className="mt-2 flex flex-col gap-2">
						<textarea
							value={importText}
							onChange={(event) => setImportText(event.target.value)}
							rows={8}
							placeholder="Cole aqui o array JSON de câmeras…"
							className="w-full rounded-md border border-zinc-700 bg-zinc-950 p-2 font-mono text-xs text-zinc-200"
						/>
						<button
							type="button"
							onClick={() => void handleImport()}
							disabled={!importText.trim()}
							className="self-start rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
						>
							Importar
						</button>
						{importMessage && <p className="text-xs text-zinc-400">{importMessage}</p>}
					</div>
				)}
			</section>

			<section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
				<div className="mb-2 flex items-center justify-between">
					<h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-300">
						{editingId ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
						{editingId ? "Editar câmera" : "Nova câmera"}
					</h2>
					{editingId && (
						<button
							type="button"
							onClick={resetForm}
							title="Cancelar edição"
							className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
						>
							<X className="h-3.5 w-3.5" />
							Cancelar
						</button>
					)}
				</div>
				<form onSubmit={handleSubmit} className="grid grid-cols-2 gap-2">
					<input
						required
						placeholder="Nome"
						value={form.name}
						onChange={(event) => setForm({ ...form, name: event.target.value })}
						className="col-span-2 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>
					<input
						required
						placeholder="xaddrs (http://..., xm://... ou vazio)"
						value={form.xaddrs}
						onChange={(event) => setForm({ ...form, xaddrs: event.target.value })}
						className="col-span-2 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>
					<input
						placeholder="Usuário"
						value={form.username}
						onChange={(event) => setForm({ ...form, username: event.target.value })}
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>
					<input
						placeholder={editingId ? "Senha (deixe em branco para manter)" : "Senha"}
						type="password"
						value={form.password}
						onChange={(event) => setForm({ ...form, password: event.target.value })}
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>

					{isXmEye ? (
						<div className="col-span-2 rounded-md border border-zinc-700 bg-zinc-950 p-2 text-xs text-zinc-300">
							{xmAddress ? (
								<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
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
						<>
							<input
								placeholder="URL baixa qualidade (rtsp://...)"
								value={form.lowQualityUrl}
								onChange={(event) => setForm({ ...form, lowQualityUrl: event.target.value })}
								className="col-span-2 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
							/>
							<input
								placeholder="URL alta qualidade (rtsp://...)"
								value={form.highQualityUrl}
								onChange={(event) => setForm({ ...form, highQualityUrl: event.target.value })}
								className="col-span-2 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
							/>
						</>
					)}

					<div className="col-span-2 flex items-center gap-2">
						<button
							type="submit"
							disabled={saving}
							className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
						>
							{saving ? "Salvando…" : editingId ? "Salvar alterações" : "Adicionar câmera"}
						</button>
						<button
							type="button"
							onClick={() => void handleTest()}
							disabled={testing || !form.xaddrs}
							className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
						>
							<PlugZap className="h-3.5 w-3.5" />
							{testing ? "Testando…" : "Testar conexão"}
						</button>
					</div>

					{formError && <p className="col-span-2 text-xs text-red-400">{formError}</p>}
					{testResult && (
						<p
							className={`col-span-2 whitespace-pre-line rounded-md border p-2 text-xs ${
								testResult.ok
									? "border-emerald-800 bg-emerald-950/40 text-emerald-300"
									: "border-red-800 bg-red-950/40 text-red-300"
							}`}
						>
							{testResult.message}
						</p>
					)}
				</form>
			</section>
		</div>
	);
}
