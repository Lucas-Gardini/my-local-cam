import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";
import path from "node:path";
import { readIfAny, writeAtomic } from "../files";

/** Node reads certificates but does not make them, and this one never needs more than these few fields. */
function der(tag: number, ...parts: Uint8Array[]): Buffer {
	const body = Buffer.concat(parts);
	const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
	return Buffer.concat([Buffer.from([tag, ...size]), body]);
}
const sequence = (...parts: Uint8Array[]) => der(0x30, ...parts);
const object = (hex: string) => der(0x06, Buffer.from(hex, "hex"));
const ECDSA_SHA256 = sequence(object("2a8648ce3d040302"));

function createCertificate(): { key: string; certificate: string } {
	const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
	const name = sequence(der(0x31, sequence(object("550403"), der(0x0c, Buffer.from("MyLocalCam")))));
	const serial = randomBytes(16);
	serial[0] = (serial[0] & 0x7f) | 0x40;
	// It is recognized by its fingerprint, and a server whose clock lost the date must still open.
	const validity = sequence(der(0x17, Buffer.from("200101000000Z")), der(0x18, Buffer.from("99991231235959Z")));
	const authority = sequence(object("551d13"), der(0x01, Buffer.from([255])), der(0x04, sequence(der(0x01, Buffer.from([255])))));
	const content = sequence(
		der(0xa0, der(0x02, Buffer.from([2]))),
		der(0x02, serial),
		ECDSA_SHA256,
		name,
		validity,
		name,
		publicKey.export({ type: "spki", format: "der" }),
		der(0xa3, sequence(authority)),
	);
	const whole = sequence(content, ECDSA_SHA256, der(0x03, Buffer.from([0]), sign("sha256", content, privateKey)));
	return {
		key: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
		certificate: new X509Certificate(whole).toString(),
	};
}

export interface Certificate {
	key: string;
	certificate: string;
	/** What goes in the pairing code. */
	fingerprint: string;
}
/** Made once. Changing it would disconnect every computer. */
export function openCertificate(folder: string): Certificate {
	const file = path.join(folder, "certificado.json");
	const saved = readIfAny(file);
	const { key, certificate } = saved ? (JSON.parse(saved.toString("utf8")) as ReturnType<typeof createCertificate>) : createCertificate();
	if (!saved) writeAtomic(file, JSON.stringify({ key, certificate }));
	return { key, certificate, fingerprint: createHash("sha256").update(new X509Certificate(certificate).raw).digest("hex").slice(0, 32) };
}
