import { t } from "@shared/i18n";
import { useState } from "react";
import { brandUrls, rtspBrands } from "@shared/rtspBrands";

interface BrandAddressProps {
	/** Address already typed or found on the network, to save typing. */
	suggestedHost: string;
	fieldClasses: string;
	onFill: (urls: { high: string; low: string }) => void;
}

export function BrandAddress({ suggestedHost, fieldClasses, onFill }: BrandAddressProps) {
	const [brandId, setBrandId] = useState("");
	const [typedHost, setTypedHost] = useState<string | null>(null);
	const [channel, setChannel] = useState("1");
	const [filled, setFilled] = useState(false);
	const brand = rtspBrands.find(({ id }) => id === brandId);
	const host = typedHost ?? suggestedHost;
	const urls = brandUrls(brandId, host, brand?.channels ? Number(channel) : 1);

	return (
		<details
			// Choosing a brand does not touch the camera yet, so the last test is still valid.
			onChange={(event) => {
				event.stopPropagation();
				setFilled(false);
			}}
			className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 px-3.5 py-2.5 text-xs text-zinc-400"
		>
			<summary className="cursor-pointer select-none font-medium text-zinc-300">
				{t("Montar as URLs pela marca da câmera")}
			</summary>
			<div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_80px]">
				<label className="flex flex-col gap-1.5 font-medium text-zinc-300">
					{t("Marca")}
					<select
						id="brand"
						value={brandId}
						onChange={(event) => setBrandId(event.target.value)}
						className={fieldClasses}
					>
						<option value="">{t("Escolha…")}</option>
						{rtspBrands.map(({ id, name }) => (
							<option key={id} value={id}>
								{name}
							</option>
						))}
					</select>
				</label>
				<label className="flex flex-col gap-1.5 font-medium text-zinc-300">
					{t("IP da câmera ou do DVR")}
					<input
						id="brand-host"
						value={host}
						placeholder="192.168.0.10"
						onChange={(event) => setTypedHost(event.target.value)}
						className={`${fieldClasses} font-mono`}
					/>
				</label>
				{brand?.channels !== false && (
					<label className="flex flex-col gap-1.5 font-medium text-zinc-300">
						{t("Canal")}
						<input
							type="number"
							min={1}
							value={channel}
							onChange={(event) => setChannel(event.target.value)}
							className={fieldClasses}
						/>
					</label>
				)}
			</div>
			{brand && <p className="mt-2.5 text-xs leading-relaxed">{t(brand.hint)}</p>}
			<div className="mt-3 flex flex-wrap items-center gap-3">
				<button
					type="button"
					disabled={!urls}
					onClick={() => {
						if (!urls) return;
						onFill(urls);
						setFilled(true);
					}}
					className="settings-secondary"
				>
					{t("Preencher URLs")}
				</button>
				<span role="status" className="text-xs">
					{filled
						? t("URLs preenchidas abaixo. Teste a conexão: o caminho pode mudar com o modelo.")
						: t("Usuário e senha continuam nos campos acima.")}
				</span>
			</div>
		</details>
	);
}
