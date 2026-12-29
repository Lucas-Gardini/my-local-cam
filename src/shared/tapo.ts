import { t } from "./i18n";
/**
 * TP-Link Tapo native (`tapo://`) address parsing and URL construction.
 *
 * Single source of truth shared by the main-process resolver and the renderer's
 * camera form.
 */

export const TAPO_DEFAULT_PORT = 8800;

export interface TapoAddress {
	host: string;
	port?: number;
}

const TAPO_ADDRESS_PATTERN = /^tapo:\/\/([^/:?#@%\\]+)(?::(\d+))?\/?$/i;
const TAPO_FORMAT_ERROR = "Endereço Tapo inválido.\nUse o formato tapo://IP ou tapo://IP:PORTA.";

export function isTapoAddress(value: string): boolean {
	return value.trim().toLowerCase().startsWith("tapo://");
}

export function parseTapoAddress(xaddrs: string): TapoAddress {
	const match = TAPO_ADDRESS_PATTERN.exec(xaddrs.trim());
	if (!match) throw new Error(t(TAPO_FORMAT_ERROR));

	const [, host, portText] = match;
	if (!host) throw new Error(t(TAPO_FORMAT_ERROR));

	if (portText === undefined) return { host };

	const port = Number(portText);
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error(t("A porta informada para a câmera Tapo é inválida."));
	}
	return { host, port };
}

export interface BuildTapoUrlInput {
	host: string;
	port?: number;
	/** 1 = secondary/low-quality stream, 0 = main/high-quality stream. */
	subtype: 0 | 1;
	username: string;
	password: string;
}

/** Builds a go2rtc-compatible `tapo://` URL with percent-encoded credentials. */
export function buildTapoUrl(input: BuildTapoUrlInput): string {
	const pass = encodeURIComponent(input.password);
	const user = input.username.trim();
	const auth = user ? `${encodeURIComponent(user)}:${pass}` : pass;
	const port = input.port === undefined ? "" : `:${input.port}`;
	return `tapo://${auth}@${input.host}${port}?subtype=${input.subtype}`;
}
