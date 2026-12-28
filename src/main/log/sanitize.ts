const HIDDEN = "[oculto]";
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every form in which a value may show up in a message. */
function forms(value: string): string[] {
	const plain = value.trim();
	return plain ? [plain, encodeURIComponent(plain), JSON.stringify(plain).slice(1, -1)] : [];
}

/**
 * Takes away what identifies the user: first the exact values the app knows (names, users, passwords,
 * hosts), and then anything that looks like an address, a folder or a key.
 */
export function createSanitizer(known: string[]): (text: string) => string {
	const values = [...new Set(known.flatMap(forms))].sort((a, b) => b.length - a.length);
	// A camera called "A" must not erase every letter "a".
	const exact = values.map((value) =>
		value.length < 4 ? `(?<![\\p{L}\\p{N}])${escape(value)}(?![\\p{L}\\p{N}])` : escape(value),
	);
	const secrets = exact.length ? new RegExp(exact.join("|"), "giu") : null;
	return (text) => {
		const clean = text
			// biome-ignore lint/suspicious/noControlCharactersInRegex: colours of a terminal
			.replace(/\u001b\[[\d;]*m/g, "")
			// The place in go2rtc's own code says what failed, and would look like a key.
			.replace(/\bgithub\.com\/[\w./-]*\/(\w+\.go:\d+)/g, "$1")
			.replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>]+/gi, "[endereço]")
			.replace(/\b(pass(?:word|wd)?|pwd|senha|token|secret|user(?:name)?|usuário|nonce|response|authorization)(["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi, `$1$2${HIDDEN}`);
		return (secrets ? clean.replace(secrets, HIDDEN) : clean)
			.replace(/\b[a-z]:\\[^\s"'<>|]*/gi, "[pasta]")
			.replace(/(?<![\w.])\/(?:home|Users|root|media|mnt|run)\/[^\s"':]*/g, "[pasta]")
			.replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "[endereço]")
			.replace(/\[?(?:[\da-f]{0,4}::[\da-f:]*|(?:[\da-f]{1,4}[:-]){5,7}[\da-f]{1,4})\]?(?:%\w+)?/gi, "[endereço]")
			.replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:local|lan|home|internal|localdomain)\b/gi, "[endereço]")
			.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, HIDDEN)
			.replace(/\b(?=[\w+/-]*\d)[\w+/-]{20,}={0,2}/g, HIDDEN);
	};
}
