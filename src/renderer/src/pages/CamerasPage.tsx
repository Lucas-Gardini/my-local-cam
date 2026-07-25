import { type FormEvent, useState } from "react";
import { Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import type { CameraInput } from "@shared/camera.types";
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
	const [creating, setCreating] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);

	const [importText, setImportText] = useState("");
	const [importOpen, setImportOpen] = useState(false);
	const [importMessage, setImportMessage] = useState<string | null>(null);

	async function handleCreate(event: FormEvent) {
		event.preventDefault();
		setCreating(true);
		setFormError(null);
		try {
			await window.myLocalCam.cameras.create(form);
			setForm(emptyForm);
			await refresh();
		} catch (error) {
			setFormError(error instanceof Error ? error.message : String(error));
		} finally {
			setCreating(false);
		}
	}

	async function handleRemove(id: string) {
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
							className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2"
						>
							<span className="text-sm">{camera.name}</span>
							<div className="flex items-center gap-1">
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
				<button
					type="button"
					onClick={() => setImportOpen((open) => !open)}
					className="flex items-center gap-1.5 text-sm font-semibold text-zinc-300"
				>
					<Upload className="h-3.5 w-3.5" />
					Importar JSON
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
				<h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-zinc-300">
					<Plus className="h-3.5 w-3.5" />
					Nova câmera
				</h2>
				<form onSubmit={handleCreate} className="grid grid-cols-2 gap-2">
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
						placeholder="Senha"
						type="password"
						value={form.password}
						onChange={(event) => setForm({ ...form, password: event.target.value })}
						className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100"
					/>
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
					<button
						type="submit"
						disabled={creating}
						className="col-span-2 self-start rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
					>
						{creating ? "Adicionando…" : "Adicionar câmera"}
					</button>
					{formError && <p className="col-span-2 text-xs text-red-400">{formError}</p>}
				</form>
			</section>
		</div>
	);
}
