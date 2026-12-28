const METADATA_ONLY_PATTERN = /^\s*(channel title|serial number)\s*:/i;

export function isRtspUrl(value: string): boolean {
	return value.trim().toLowerCase().startsWith("rtsp://");
}

export function isHttpStreamUrl(value: string): boolean {
	const trimmed = value.trim().toLowerCase();
	return trimmed.startsWith("http://") || trimmed.startsWith("https://");
}

/** True when the field only carries XMEye channel metadata, not a usable URL. */
export function isMetadataOnly(value: string): boolean {
	if (!value.trim()) return true;
	return value
		.split("\n")
		.every((line) => line.trim() === "" || METADATA_ONLY_PATTERN.test(line));
}

export function injectCredentials(rtspUrl: string, username: string, password: string): string {
	const url = new URL(rtspUrl);
	if (!url.username && !url.password) {
		url.username = encodeURIComponent(username);
		url.password = encodeURIComponent(password);
	}
	return url.toString();
}

const COMBINING_DIACRITICS_RANGE_START = 0x0300;
const COMBINING_DIACRITICS_RANGE_END = 0x036f;

function stripDiacritics(value: string): string {
	let result = "";
	for (const char of value) {
		const code = char.codePointAt(0) ?? 0;
		if (code < COMBINING_DIACRITICS_RANGE_START || code > COMBINING_DIACRITICS_RANGE_END) {
			result += char;
		}
	}
	return result;
}

export function slugify(value: string): string {
	return stripDiacritics(value.normalize("NFD"))
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
}
