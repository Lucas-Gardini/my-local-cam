import { t } from "@shared/i18n";
import type { ImportResult } from "@shared/camera.types";
import { checkImportFile, failedOnly, parseCameraImport } from "@shared/cameraImport";
import { FileJson, Upload, X } from "lucide-react";
import { useUnsaved } from "../lib/unsaved";
import { type DragEvent, useRef, useState } from "react";

interface ImportCamerasProps {
	onClose: () => void;
	onImported: (result: ImportResult) => Promise<void>;
	children?: React.ReactNode;
}

const plural = (count: number) => `${count} ${count === 1 ? t("câmera") : t("câmeras")}`;

export function ImportCameras({ onClose, onImported, children }: ImportCamerasProps) {
	const [text, setText] = useState("");
	// The content holds passwords: it is never shown, only the name and the count.
	const [file, setFile] = useState<{ name: string; json: string; count: number } | null>(null);
	const [dragging, setDragging] = useState(false);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
	useUnsaved(!!file || !!text.trim());
	const picker = useRef<HTMLInputElement>(null);

	function fail(error: unknown) {
		setMessage({ error: true, text: error instanceof Error ? error.message : String(error) });
	}

	async function choose(files: FileList | null) {
		if (busy || !files?.length) return;
		setMessage(null);
		setFile(null);
		try {
			if (files.length > 1) throw new Error(t("Escolha um arquivo por vez."));
			const [chosen] = files;
			checkImportFile(chosen.size);
			const json = await chosen.text().catch(() => {
				throw new Error(t("Não foi possível ler o arquivo."));
			});
			setFile({ name: chosen.name, json, count: parseCameraImport(json).length });
		} catch (error) {
			fail(error);
		}
	}

	function drop(event: DragEvent) {
		event.preventDefault();
		setDragging(false);
		void choose(event.dataTransfer.files);
	}

	async function submit() {
		const json = file?.json ?? text;
		setMessage(null);
		setBusy(true);
		try {
			parseCameraImport(json);
			const result = await window.myLocalCam.cameras.importJson(json);
			const { errors } = result;
			if (errors.length) {
				const rest = failedOnly(json, errors);
				if (file) setFile({ ...file, json: rest, count: errors.length });
				else setText(rest);
			} else if (file) setFile(null);
			else setText("");
			setMessage({
				error: errors.length > 0,
				text: errors.length
					? t("Importadas: {0}. Falharam: {1}, mantidas aqui para tentar de novo.\n{2}", result.imported, errors.length, errors
							.map((error) => `${error.name}: ${error.message}`)
							.join("\n"))
					: `${plural(result.imported)} ${result.imported === 1 ? "importada" : "importadas"}.`,
			});
			await onImported(result);
		} catch (error) {
			fail(error);
		} finally {
			setBusy(false);
		}
	}

	return (
		<section
			aria-label={t("Importar câmeras")}
			className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-5"
		>
			<div className="mb-3 flex items-center justify-between">
				<div>
					<div className="eyebrow">{t("Importação em lote")}</div>
					<h2 className="mt-0.5 text-sm font-semibold text-zinc-100">{t("Importar câmeras")}</h2>
				</div>
				<button
					type="button"
					title={t("Fechar importação")}
					aria-label={t("Fechar importação")}
					onClick={onClose}
					className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
				>
					<X className="h-4 w-4" />
				</button>
			</div>

			<div
				data-import-drop
				onDragOver={(event) => {
					event.preventDefault();
					setDragging(true);
				}}
				onDragLeave={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget as Node | null))
						setDragging(false);
				}}
				onDrop={drop}
				className={`flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-3 ${
					dragging ? "border-zinc-400" : "border-zinc-700"
				}`}
			>
				<input
					ref={picker}
					type="file"
					accept=".json,application/json"
					hidden
					onChange={(event) => {
						const input = event.currentTarget;
						void choose(input.files).finally(() => {
							// Lets the same file be chosen again after it is fixed.
							input.value = "";
						});
					}}
				/>
				{file ? (
					<>
						<FileJson className="h-4 w-4 shrink-0 text-zinc-400" />
						<span role="status" className="min-w-0 flex-1 truncate text-xs text-zinc-200">
							{file.name} · {plural(file.count)}
						</span>
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								setFile(null);
								setMessage(null);
							}}
							className="settings-secondary"
						>
							{t("Remover")}
						</button>
					</>
				) : (
					<>
						<button
							type="button"
							disabled={busy}
							onClick={() => picker.current?.click()}
							className="settings-secondary flex items-center gap-1.5"
						>
							<Upload className="h-3.5 w-3.5" />
							{t("Escolher arquivo .json")}
						</button>
						<span className="text-xs text-zinc-400">{t("ou arraste o arquivo para cá")}</span>
					</>
				)}
			</div>

			{!file && (
				<>
					<div className="my-3 flex items-center gap-3">
						<span className="h-px flex-1 bg-zinc-800/80" />
						<span className="eyebrow">{t("ou cole o JSON")}</span>
						<span className="h-px flex-1 bg-zinc-800/80" />
					</div>
					<textarea
						aria-label={t("JSON de câmeras")}
						value={text}
						disabled={busy}
						onChange={(event) => setText(event.target.value)}
						rows={6}
						placeholder={t("Cole aqui o array JSON de câmeras…")}
						className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
					/>
				</>
			)}

			{children && <div className="mt-3">{children}</div>}
			<div className="mt-3 flex flex-wrap items-center gap-3">
				<button
					type="button"
					onClick={() => void submit()}
					disabled={busy || (!file && !text.trim())}
					className="settings-primary"
				>
					{busy ? t("Importando…") : file ? t("Importar {0}", plural(file.count)) : t("Importar")}
				</button>
				{message && (
					<p
						role={message.error ? "alert" : "status"}
						className={`min-w-0 flex-1 whitespace-pre-line text-xs ${
							message.error ? "text-red-400" : "text-zinc-400"
						}`}
					>
						{message.text}
					</p>
				)}
			</div>
		</section>
	);
}
