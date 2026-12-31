/** Where the server is, how to recognize it and the secret that is used once. Made to be copied, not typed. */
export interface Pairing {
	address: string;
	port: number;
	/** First half of the SHA-256 of the certificate, in hexadecimal. */
	fingerprint: string;
	secret: string;
}

// The same letters of the one-time codes, plus a last one: nothing here is typed by hand.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789L";
const SECRET = 8;
const BYTES = 4 + 2 + 16;
const LENGTH = Math.ceil((BYTES * 8) / 5);

export function encodePairing({ address, port, fingerprint, secret }: Pairing): string {
	const bytes = [...address.split(".").map(Number), port >> 8, port & 255, ...(fingerprint.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16))];
	const bits = bytes.map((byte) => byte.toString(2).padStart(8, "0")).join("").padEnd(LENGTH * 5, "0");
	const code = (bits.match(/.{5}/g) ?? []).map((group) => ALPHABET[Number.parseInt(group, 2)]).join("") + secret;
	return (code.match(/.{1,6}/g) ?? []).join("-");
}
/** Null when it is not one of these codes. */
export function decodePairing(typed: string): Pairing | null {
	const code = typed.replace(/[\s-]/g, "").toUpperCase();
	if (code.length !== LENGTH + SECRET || [...code].some((letter) => !ALPHABET.includes(letter))) return null;
	const bits = [...code.slice(0, LENGTH)].map((letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, "0")).join("");
	const bytes = (bits.slice(0, BYTES * 8).match(/.{8}/g) ?? []).map((group) => Number.parseInt(group, 2));
	return {
		address: bytes.slice(0, 4).join("."),
		port: bytes[4] * 256 + bytes[5],
		fingerprint: bytes.slice(6).map((byte) => byte.toString(16).padStart(2, "0")).join(""),
		secret: code.slice(LENGTH),
	};
}
