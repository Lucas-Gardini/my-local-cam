import { t } from "@shared/i18n";
import type { CameraTestResult, TestPicture } from "@shared/camera.types";
import { useEffect, useState } from "react";

function Picture({ label, picture }: { label: string; picture: TestPicture }) {
	const [url, setUrl] = useState<string>();
	const [size, setSize] = useState("");
	const [failed, setFailed] = useState(false);
	const jpeg = picture.format === "jpeg";
	useEffect(() => {
		setSize("");
		setFailed(false);
		if (!picture.frame) return setUrl(undefined);
		// Only in memory, and gone together with the result.
		const created = URL.createObjectURL(new Blob([picture.frame as Uint8Array<ArrayBuffer>], { type: jpeg ? "image/jpeg" : "video/mp4" }));
		setUrl(created);
		return () => URL.revokeObjectURL(created);
	}, [jpeg, picture]);

	return (
		<figure className="min-w-0 flex-1 overflow-hidden rounded-xl border border-zinc-800 bg-black" data-test-picture={label}>
			<div className="flex h-36 items-center justify-center">
				{url && !failed ? jpeg ? (
					<img
						src={url}
						alt={t("Imagem de teste em {0}", label)}
						className="h-full w-full object-contain"
						onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
							setSize(`${naturalWidth}×${naturalHeight}`)
						}
						onError={() => setFailed(true)}
					/>
				) : (
					<video
						src={url}
						muted
						playsInline
						aria-label={t("Imagem de teste em {0}", label)}
						className="h-full w-full object-contain"
						onLoadedMetadata={({ currentTarget: { videoWidth, videoHeight } }) => {
							if (videoWidth) setSize(`${videoWidth}×${videoHeight}`);
							else setFailed(true);
						}}
						onError={() => setFailed(true)}
					/>
				) : (
					<p className="px-3 text-center text-xs leading-relaxed text-zinc-400">
						{failed
							? t("Este computador não abre o formato desta imagem.")
							: t("Conectada, mas não enviou uma imagem a tempo.")}
					</p>
				)}
			</div>
			<figcaption className="border-t border-zinc-800 px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] text-zinc-300">
				{[label, size, picture.codec].filter(Boolean).join(" · ")}
			</figcaption>
		</figure>
	);
}

/** What the camera shows, to know which one it is before saving. */
export function TestPictures({ result: { low, high, same } }: { result: Pick<CameraTestResult, "low" | "high" | "same"> }) {
	if (!low && !high) return null;
	return (
		<div className="w-full">
			<div className="flex gap-2.5">
				{same && low ? (
					<Picture label={t("SD e HD")} picture={low} />
				) : (
					<>
						{low && <Picture label="SD" picture={low} />}
						{high && <Picture label="HD" picture={high} />}
					</>
				)}
			</div>
			{same && (
				<p className="mt-2 text-xs text-amber-300">
					{t("SD e HD são a mesma transmissão. Trocar a qualidade desta câmera não alivia o computador nem a rede.")}
				</p>
			)}
		</div>
	);
}
