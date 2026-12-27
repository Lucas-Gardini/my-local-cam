import { isXmAddress, parseXmAddress } from "./xmeye";

export type DvrKind = "xm" | "onvif";

const XM_PORT = 34567;
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i;

/** Accepts just the IP. The result points to the first channel, or is null if the text is not an address. */
export function dvrAddress(kind: DvrKind, text: string): string | null {
	const typed = text.trim();
	try {
		if (kind === "xm") {
			if (isXmAddress(typed)) {
				const { host, port } = parseXmAddress(typed);
				return `xm://${host}:${port}/:0`;
			}
			if (!HOST.test(typed)) return null;
			const [host, port = XM_PORT] = typed.split(":");
			const address = `xm://${host}:${port}/:0`;
			parseXmAddress(address);
			return address;
		}
		const url = new URL(HOST.test(typed) ? `http://${typed}/onvif/device_service` : typed);
		if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
		url.hash = "";
		return url.toString();
	} catch {
		return null;
	}
}

/** The channel of a DVR travels in the ONVIF address itself, as it already does in `xm://`. */
export function onvifChannelOf(xaddrs: string): number {
	return Number(/#channel=([1-9]\d{0,3})$/.exec(xaddrs.trim())?.[1] ?? 1);
}

export function withOnvifChannel(xaddrs: string, channel: number): string {
	const address = xaddrs.trim().replace(/#.*$/, "");
	return channel > 1 ? `${address}#channel=${channel}` : address;
}
