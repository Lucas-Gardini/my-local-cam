import { t } from "./i18n";
/**
 * XMEye/DVR-IP address parsing and dvrip:// URL construction.
 *
 * Single source of truth shared by the main-process resolver
 * (src/main/cameras/xmResolver.ts) and the renderer's camera form, so both
 * sides agree on what counts as a valid `xm://` address without duplicating
 * the regex/validation logic.
 */

export interface XmAddress {
	host: string;
	port: number;
	channel: number;
}

// Reference format: xm://HOST:PORT/:CHANNEL (trailing slash tolerated).
const XM_ADDRESS_PATTERN = /^xm:\/\/([^/:]+):(\d+)\/:(\d+)\/?$/i;

const XM_FORMAT_ERROR = "Endereço XMEye inválido.\nUse o formato xm://IP:PORTA/:CANAL.";

export function isXmAddress(xaddrs: string): boolean {
	return xaddrs.trim().toLowerCase().startsWith("xm://");
}

/** Parses and strictly validates an `xm://host:port/:channel` address. Throws with a friendly PT-BR message. */
export function parseXmAddress(xaddrs: string): XmAddress {
	const trimmed = xaddrs.trim();
	const match = XM_ADDRESS_PATTERN.exec(trimmed);
	if (!match) {
		throw new Error(t(XM_FORMAT_ERROR));
	}

	const [, host, portText, channelText] = match;
	if (!host) {
		throw new Error(t(XM_FORMAT_ERROR));
	}

	const port = Number(portText);
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error(t("A porta informada para o DVR é inválida."));
	}

	const channel = Number(channelText);
	if (!Number.isInteger(channel) || channel < 0) {
		throw new Error(t("O canal deve ser um número inteiro maior ou igual a zero."));
	}

	return { host, port, channel };
}

export interface BuildDvripUrlInput {
	host: string;
	port: number;
	channel: number;
	/** 1 = secondary/low-quality stream, 0 = main/high-quality stream. */
	subtype: 0 | 1;
	username: string;
	password: string;
}

/** Builds a go2rtc-compatible dvrip:// source URL. Credentials are percent-encoded so special characters can't break the URL. */
export function buildDvripUrl(input: BuildDvripUrlInput): string {
	const user = encodeURIComponent(input.username);
	const pass = encodeURIComponent(input.password);
	return `dvrip://${user}:${pass}@${input.host}:${input.port}?channel=${input.channel}&subtype=${input.subtype}`;
}

/** Masks embedded credentials for any place a source URL might be logged or shown. Never log/display a raw dvrip:// URL. */
export function sanitizeSourceUrl(url: string): string {
	try {
		const parsed = new URL(url);
		if (parsed.username || parsed.password) {
			parsed.username = "***";
			parsed.password = "***";
		}
		return parsed.toString();
	} catch {
		return url.replace(/\/\/[^/@]+@/, "//***:***@");
	}
}
