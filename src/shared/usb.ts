import { t } from "./i18n";
/**
 * USB webcam (`usb://<index>`) address parsing and validation.
 *
 * Raw `ffmpeg:` and `v4l2:` sources are never persisted or accepted from user
 * input or backups — only a validated integer index is stored and later
 * translated in memory inside the main process.
 */

export const MAX_USB_INDEX = 63;

const USB_ADDRESS_PATTERN = /^usb:\/\/(0|[1-9]\d*)\/?$/i;
const USB_FORMAT_ERROR = "Endereço de webcam USB inválido.\nUse o formato usb://0 até usb://{0}.";

export function isUsbAddress(value: string): boolean {
	return value.trim().toLowerCase().startsWith("usb://");
}

export function parseUsbAddress(xaddrs: string): { index: number } {
	const match = USB_ADDRESS_PATTERN.exec(xaddrs.trim());
	if (!match) throw new Error(t(USB_FORMAT_ERROR, MAX_USB_INDEX));

	const index = Number(match[1]);
	if (!Number.isInteger(index) || index < 0 || index > MAX_USB_INDEX) {
		throw new Error(t(USB_FORMAT_ERROR, MAX_USB_INDEX));
	}
	return { index };
}

export function normalizeUsbAddress(index: number): string {
	if (!Number.isInteger(index) || index < 0 || index > MAX_USB_INDEX) {
		throw new Error(t(USB_FORMAT_ERROR, MAX_USB_INDEX));
	}
	return `usb://${index}`;
}
