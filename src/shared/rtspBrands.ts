import type { Text } from "./i18n";
interface RtspBrand {
	id: string;
	name: string;
	/** Recorders of the brand use the same path with another channel. */
	channels: boolean;
	high(channel: number): string;
	low(channel: number): string;
	hint: Text;
}

const realmonitor = (channel: number, subtype: number) => `/cam/realmonitor?channel=${channel}&subtype=${subtype}`;
const preview = (channel: number, stream: string) => `/Preview_${String(channel).padStart(2, "0")}_${stream}`;

/** Paths checked in each maker's documentation. They can still change with the model, so the user may edit them. */
export const rtspBrands: RtspBrand[] = [
	{
		id: "intelbras",
		name: "Intelbras",
		channels: true,
		high: (channel) => realmonitor(channel, 0),
		low: (channel) => realmonitor(channel, 1),
		hint: "Formato do manual da linha VIP. Nas câmeras Mibo, a senha costuma ser a chave de acesso da etiqueta.",
	},
	{
		id: "hikvision",
		name: "Hikvision",
		channels: true,
		high: (channel) => `/Streaming/Channels/${channel}01`,
		low: (channel) => `/Streaming/Channels/${channel}02`,
		hint: "Use o usuário e a senha do aparelho, não a conta do Hik-Connect.",
	},
	{
		id: "dahua",
		name: "Dahua / Amcrest",
		channels: true,
		high: (channel) => realmonitor(channel, 0),
		low: (channel) => realmonitor(channel, 1),
		hint: "Use o usuário e a senha do aparelho, não a conta do aplicativo.",
	},
	{
		id: "tapo",
		name: "TP-Link Tapo",
		channels: false,
		high: () => "/stream1",
		low: () => "/stream2",
		hint: "Antes, crie uma conta da câmera no aplicativo Tapo, nas configurações avançadas. Ela é diferente da conta TP-Link. A maioria dos modelos a bateria não aceita RTSP.",
	},
	{
		id: "reolink",
		name: "Reolink",
		channels: true,
		high: (channel) => preview(channel, "main"),
		low: (channel) => preview(channel, "sub"),
		hint: "Na maioria dos modelos, a porta RTSP vem desligada. Ligue-a nas configurações de rede da câmera.",
	},
];

const HOST = /^([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?$/i;

/** Without the password: it is added, already escaped, when the camera is saved. */
export function brandUrls(id: string, address: string, channel: number): { high: string; low: string } | null {
	const brand = rtspBrands.find((item) => item.id === id);
	const [, host, port = "554"] = HOST.exec(address.trim()) ?? [];
	if (!brand || !host || !Number(port) || Number(port) > 65535) return null;
	if (!Number.isInteger(channel) || channel < 1) return null;
	const base = `rtsp://${host}:${port}`;
	return { high: base + brand.high(channel), low: base + brand.low(channel) };
}
