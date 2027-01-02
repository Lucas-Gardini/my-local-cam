import { t } from "@shared/i18n";
import qrcode from "qrcode-generator";
import { useEffect, useState } from "react";

export function QrCode({ text }: { text: string }) {
	const qr = qrcode(0, "M");
	qr.addData(text);
	qr.make();
	const size = qr.getModuleCount();
	let path = "";
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
	// Fixed colours: readers need dark on light in both themes.
	return (
		<svg
			role="img"
			aria-label={t("QR code para conectar um aparelho")}
			viewBox={`-3 -3 ${size + 6} ${size + 6}`}
			className="h-44 w-44 shrink-0 rounded-xl"
			style={{ background: "#fff" }}
			shapeRendering="crispEdges"
		>
			<path d={path} fill="#000" />
		</svg>
	);
}

/** Null when there is no code or its time is over. `left` is in seconds. */
export function usePairing(pairing: { code: string; expiresAt: number } | null) {
	const [now, setNow] = useState(Date.now);
	const waiting = !!pairing;
	useEffect(() => {
		if (!waiting) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [waiting]);
	if (!pairing || pairing.expiresAt <= now) return null;
	return { code: pairing.code, left: Math.ceil((pairing.expiresAt - now) / 1000) };
}

export const PairingCode = ({ code }: { code: string }) => (
	<p className="mt-1 select-text font-mono text-xl font-semibold tracking-widest text-zinc-100">
		{code.slice(0, 4)}-{code.slice(4)}
	</p>
);
export const Countdown = ({ left }: { left: number }) => (
	<p className="mt-2 tabular-nums">
		{t("Vale para um aparelho, por mais")} {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.
	</p>
);
