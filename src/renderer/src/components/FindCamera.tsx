import { t } from "@shared/i18n";
import type { CameraMutation, CameraSearch, CameraViewModel } from "@shared/camera.types";
import { Radar } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface FindCameraProps {
	camera: CameraViewModel;
	/** The user already asked, on the screen they came from. */
	startNow: boolean;
	onMoved: (result: CameraMutation) => Promise<void>;
}

const messages: Record<Exclude<CameraSearch["state"], "moved">, string> = {
	same: t("A câmera respondeu no mesmo endereço, então o IP não mudou. Confira a senha e as URLs."),
	missing: t("A câmera não respondeu em nenhum endereço. Confira se ela está ligada e na mesma rede."),
	ambiguous: t("Mais de um aparelho se apresenta como esta câmera. Confira o IP no roteador e troque o endereço à mão."),
};

/** Looks for a camera whose IP changed. The new address only counts after the user agrees. */
export function FindCamera({ camera, startNow, onMoved }: FindCameraProps) {
	const [busy, setBusy] = useState<"search" | "move" | null>(null);
	const [result, setResult] = useState<CameraSearch | null>(null);
	const [error, setError] = useState("");
	const run = useRef(0);
	useEffect(
		() => () => {
			run.current++;
		},
		[],
	);

	async function search() {
		const id = ++run.current;
		setBusy("search");
		setResult(null);
		setError("");
		try {
			const found = await window.myLocalCam.cameras.findAgain(camera.id);
			if (id === run.current) setResult(found);
		} catch {
			if (id === run.current) setError(t("Não foi possível procurar. Confira se o computador está conectado à rede."));
		} finally {
			if (id === run.current) setBusy(null);
		}
	}
	const start = useRef(search);
	start.current = search;
	useEffect(() => {
		if (startNow) void start.current();
	}, [startNow]);

	async function move(to: string) {
		setBusy("move");
		try {
			await onMoved(await window.myLocalCam.cameras.confirmMove(camera.id, to));
		} catch {
			setError(t("Não foi possível trocar o endereço. Procure de novo."));
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className="mb-6 rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<div className="text-xs font-medium text-zinc-200">{t("A câmera mudou de IP?")}</div>
					<p className="mt-0.5 text-xs text-zinc-400">{t("Procura o mesmo aparelho em outro endereço da rede.")}</p>
				</div>
				<button
					type="button"
					disabled={busy !== null}
					onClick={() => void search()}
					className="settings-secondary flex items-center gap-1.5"
				>
					<Radar className={`h-3.5 w-3.5 ${busy === "search" ? "animate-pulse motion-reduce:animate-none" : ""}`} />
					{busy === "search" ? t("Procurando…") : t("Procurar na rede")}
				</button>
			</div>
			{result && result.state !== "moved" && (
				<p role="status" className="mt-2.5 text-xs text-zinc-400">
					{messages[result.state]}
				</p>
			)}
			{result?.state === "moved" && (
				<div role="status" className="mt-3 border-t border-zinc-800 pt-3 text-xs text-zinc-300">
					<p>{t("Um aparelho com a mesma identificação respondeu em outro endereço:")}</p>
					<dl className="my-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono">
						<dt className="text-zinc-400">{t("Antigo")}</dt>
						<dd>{result.from}</dd>
						<dt className="text-zinc-400">{t("Novo")}</dt>
						<dd className="text-zinc-100">{result.to}</dd>
					</dl>
					{result.others.length > 0 && <p>{t("Também muda:")} {result.others.join(", ")}.</p>}
					<p className="mt-1 text-xs leading-relaxed text-zinc-400">
						{t("Ao trocar, o usuário e a senha desta câmera passam a ser enviados ao endereço novo. Confirme só se reconhecer a sua rede. Nome, layouts e preferências continuam iguais.")}
					</p>
					<div className="mt-3 flex gap-2">
						<button
							type="button"
							disabled={busy !== null}
							onClick={() => void move(result.to)}
							className="settings-primary"
						>
							{t("Trocar endereço")}
						</button>
						<button
							type="button"
							disabled={busy !== null}
							onClick={() => setResult(null)}
							className="settings-secondary"
						>
							{t("Manter como está")}
						</button>
					</div>
				</div>
			)}
			{error && (
				<p role="alert" className="mt-2.5 text-xs text-red-400">
					{error}
				</p>
			)}
		</div>
	);
}
