import { t } from "@shared/i18n";
import type { Camera, CameraInput, CameraSourceType } from "@shared/camera.types";
import { isTapoAddress, parseTapoAddress, TAPO_DEFAULT_PORT } from "@shared/tapo";
import { isUsbAddress, parseUsbAddress } from "@shared/usb";
import { isXmAddress, parseXmAddress } from "@shared/xmeye";
import { isHttpStreamUrl, isMetadataOnly, isRtspUrl } from "./sourceUtils";

export const AUTHENTICATION_REFUSED = "Autenticação recusada.";
export class CameraError extends Error {}

export function cameraErrorMessage(error: unknown) {
	if (error instanceof CameraError) return error.message;
	const message = error instanceof Error ? error.message : "";
	if (/401|403|authori|authentic|forbidden/i.test(message))
		return t(AUTHENTICATION_REFUSED);
	if (/timeout|timedout/i.test(message)) return t("Tempo de conexão esgotado.");
	if (/ECONN|EHOST|ENET|ENOTFOUND/i.test(message))
		return t("Câmera indisponível.");
	return t("Não foi possível concluir a operação. Verifique a fonte e as credenciais.");
}

export function parseRtsp(raw: string): URL {
	const url = new URL(raw);
	if (
		!isRtspUrl(raw) ||
		!url.hostname ||
		url.hash ||
		/[%\\]/.test(url.hostname)
	) {
		throw new CameraError(t("URL RTSP inválida."));
	}
	return url;
}

export function parseHttpStream(raw: string): URL {
	const url = new URL(raw);
	if (
		!isHttpStreamUrl(raw) ||
		!url.hostname ||
		url.hash ||
		/[%\\]/.test(url.hostname)
	) {
		throw new CameraError(t("URL HTTP inválida."));
	}
	return url;
}

export function destination(raw: string, allowStreamUserinfo = false) {
	if (isXmAddress(raw)) {
		const { host, port } = parseXmAddress(raw);
		if (!/^[a-z0-9.-]+$/i.test(host))
			throw new CameraError(t("Endereço XMEye inválido."));
		return "xm://" + host.toLowerCase() + ":" + port;
	}
	if (isTapoAddress(raw)) {
		const { host, port } = parseTapoAddress(raw);
		return "tapo://" + host.toLowerCase() + ":" + (port ?? TAPO_DEFAULT_PORT);
	}
	if (isUsbAddress(raw)) {
		const { index } = parseUsbAddress(raw);
		return "usb://" + index;
	}
	if (isRtspUrl(raw)) {
		const url = parseRtsp(raw);
		return "rtsp://" + url.hostname.toLowerCase() + ":" + (url.port || 554);
	}
	if (isHttpStreamUrl(raw)) {
		const url = parseHttpStream(raw);
		if (!allowStreamUserinfo && (url.username || url.password)) {
			throw new CameraError(t("Informe um endereço ONVIF sem credenciais."));
		}
		return url.origin;
	}
	throw new CameraError(t("Fonte não permitida."));
}

export function isAllowedBackupSource(
	sourceType: CameraSourceType,
	source: string,
): boolean {
	try {
		switch (sourceType) {
			case "rtsp":
			case "onvif":
				parseRtsp(source);
				return true;
			case "dvrip": {
				if (!source.toLowerCase().startsWith("dvrip://")) return false;
				const url = new URL(source);
				return Boolean(url.hostname) && !url.hash;
			}
			case "http":
				parseHttpStream(source);
				return true;
			case "tapo": {
				if (!isTapoAddress(source)) return false;
				const url = new URL(source);
				return Boolean(url.hostname) && !url.hash;
			}
			case "usb": {
				parseUsbAddress(source);
				return true;
			}
			default:
				return false;
		}
	} catch {
		return false;
	}
}

export function retainRtspCredentials(raw: string, source: string) {
	const target = isHttpStreamUrl(raw) ? parseHttpStream(raw) : parseRtsp(raw);
	const previous = isHttpStreamUrl(source) ? parseHttpStream(source) : parseRtsp(source);
	if (!previous.password || target.password) return raw;
	if (
		destination(raw, true) !== destination(source, true) ||
		(target.username && target.username !== previous.username)
	) {
		throw new CameraError(
			t("Destino ou usuário alterado. Informe a senha novamente."),
		);
	}
	target.username = previous.username;
	target.password = previous.password;
	return target.toString();
}

export function prepareInput(
	input: CameraInput,
	current?: Camera,
): CameraInput {
	const explicit = [input.lowQualityUrl, input.highQualityUrl].filter(
		(value) => !isMetadataOnly(value),
	);
	const xm = isXmAddress(input.xaddrs);
	const tapo = isTapoAddress(input.xaddrs);
	const usb = isUsbAddress(input.xaddrs);
	const derived = xm || tapo || usb;

	if ((tapo || usb) && explicit.length) {
		throw new CameraError(
			t("Não informe URLs de qualidade para este tipo de câmera."),
		);
	}
	if (!derived && explicit.length) {
		const allRtsp = explicit.every(isRtspUrl);
		const allHttp = explicit.every(isHttpStreamUrl);
		if (!allRtsp && !allHttp) {
			throw new CameraError(
				t("Informe URLs RTSP ou HTTP válidas (sem misturar os dois tipos)."),
			);
		}
	}

	const targets = derived || !explicit.length
		? [destination(input.xaddrs)]
		: explicit.map((value) => destination(value, true));

	if (usb) return input;

	if (!input.password && current?.password) {
		const allowed =
			current.sourceType === "rtsp" || current.sourceType === "http"
				? [current.lowQualitySource, current.highQualitySource]
						.filter((v): v is string => !!v)
						.map((value) => destination(value, true))
				: [destination(current.xaddrs)];
		if (
			current.username !== input.username ||
			targets.some((target) => !allowed.includes(target))
		) {
			throw new CameraError(
				t("Destino ou usuário alterado. Informe a senha novamente."),
			);
		}
		return { ...input, password: current.password };
	}
	return input;
}
