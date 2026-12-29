import { t } from "@shared/i18n";
import type { FoundDevice } from "@shared/camera.types";

interface FoundDevicesProps {
	devices: FoundDevice[];
	disabled: boolean;
	onChoose: (device: FoundDevice) => void;
}

const describe = ({ kind, host, model, channels }: FoundDevice) =>
	[kind === "xm" ? "XMEye" : "ONVIF", model, channels && channels > 1 && `${channels} canais`, host]
		.filter(Boolean)
		.join(" · ");

/** What answered the search, or what to check when nothing did. */
export function FoundDevices({ devices, disabled, onChoose }: FoundDevicesProps) {
	if (!devices.length)
		return (
			<div role="status" className="mt-2.5 text-xs leading-relaxed text-zinc-400">
				<p className="font-medium text-zinc-200">{t("Nenhum aparelho respondeu. Confira:")}</p>
				<ul className="mt-1 list-disc space-y-0.5 pl-4">
					<li>{t("A câmera está ligada e na mesma rede do computador, fora do Wi-Fi de visitantes.")}</li>
					<li>{t("O ONVIF está ativado no aplicativo ou na página da câmera. Em muitas marcas ele vem desligado.")}</li>
					<li>{t("O firewall do computador permite o MyLocalCam em redes privadas.")}</li>
				</ul>
				<p className="mt-1">{t("Sabendo o IP, dá para montar o endereço pela marca, logo abaixo.")}</p>
			</div>
		);
	return (
		<>
			<p role="status" className="mt-2.5 text-xs text-zinc-400">
				{t("Escolha um aparelho e confirme os dados.")}
			</p>
			<ul aria-label={t("Aparelhos encontrados")} className="mt-2.5 flex flex-col gap-1">
				{devices.map((device) => (
					<li key={device.address}>
						<button
							type="button"
							disabled={disabled}
							title={device.address}
							onClick={() => onChoose(device)}
							className="flex w-full items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-left transition-colors hover:border-zinc-600"
						>
							<span className="min-w-0">
								<span className="block truncate text-xs font-medium text-zinc-100">{device.name ?? device.host}</span>
								<span className="block truncate font-mono text-xs text-zinc-400">{describe(device)}</span>
							</span>
							{device.registered.length > 0 && (
								<span
									title={device.registered.join(", ")}
									className="max-w-[45%] shrink-0 truncate rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300"
								>
									{t("Cadastrada:")} {device.registered[0]}
									{device.registered.length > 1 && ` +${device.registered.length - 1}`}
								</span>
							)}
						</button>
					</li>
				))}
			</ul>
		</>
	);
}
