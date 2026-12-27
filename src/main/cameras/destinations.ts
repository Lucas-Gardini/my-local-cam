import type { Camera, CameraInput } from "@shared/camera.types";
import { isXmAddress, parseXmAddress } from "@shared/xmeye";
import { isMetadataOnly, isRtspUrl } from "./sourceUtils";

export const AUTHENTICATION_REFUSED = "Autenticação recusada.";
export class CameraError extends Error {}

export function cameraErrorMessage(error: unknown) {
	if (error instanceof CameraError) return error.message;
	const message = error instanceof Error ? error.message : "";
	if (/401|403|authori|authentic|forbidden/i.test(message))
		return AUTHENTICATION_REFUSED;
	if (/timeout|timedout/i.test(message)) return "Tempo de conexão esgotado.";
	if (/ECONN|EHOST|ENET|ENOTFOUND/i.test(message))
		return "Câmera indisponível.";
	return "Não foi possível concluir a operação. Verifique a fonte e as credenciais.";
}

export function parseRtsp(raw: string): URL {
	const url = new URL(raw);
	if (
		!isRtspUrl(raw) ||
		!url.hostname ||
		url.hash ||
		/[%\\]/.test(url.hostname)
	) {
		throw new CameraError("URL RTSP inválida.");
	}
	return url;
}

export function destination(raw: string) {
	if (isXmAddress(raw)) {
		const { host, port } = parseXmAddress(raw);
		if (!/^[a-z0-9.-]+$/i.test(host))
			throw new CameraError("Endereço XMEye inválido.");
		return "xm://" + host.toLowerCase() + ":" + port;
	}
	const url = isRtspUrl(raw) ? parseRtsp(raw) : new URL(raw);
	if (url.protocol === "rtsp:")
		return "rtsp://" + url.hostname.toLowerCase() + ":" + (url.port || 554);
	if (
		!["http:", "https:"].includes(url.protocol) ||
		url.username ||
		url.password
	) {
		throw new CameraError("Informe um endereço ONVIF sem credenciais.");
	}
	return url.origin;
}

export function retainRtspCredentials(raw: string, source: string) {
	const target = parseRtsp(raw);
	const previous = parseRtsp(source);
	if (!previous.password || target.password) return raw;
	if (
		destination(raw) !== destination(source) ||
		(target.username && target.username !== previous.username)
	) {
		throw new CameraError(
			"Destino ou usuário alterado. Informe a senha novamente.",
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
	if (!xm && explicit.some((value) => !isRtspUrl(value)))
		throw new CameraError("Informe URLs RTSP válidas.");
	const requested = xm || !explicit.length ? [input.xaddrs] : explicit;
	const targets = requested.map(destination);
	if (!input.password && current?.password) {
		const allowed =
			current.sourceType === "rtsp"
				? [current.lowQualitySource, current.highQualitySource]
						.filter((v): v is string => !!v)
						.map(destination)
				: [destination(current.xaddrs)];
		if (
			current.username !== input.username ||
			targets.some((target) => !allowed.includes(target))
		) {
			throw new CameraError(
				"Destino ou usuário alterado. Informe a senha novamente.",
			);
		}
		return { ...input, password: current.password };
	}
	return input;
}
