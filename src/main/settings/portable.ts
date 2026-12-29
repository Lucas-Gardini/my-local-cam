import { t } from "@shared/i18n";
import { randomBytes, scrypt, createCipheriv, createDecipheriv } from "node:crypto";
import { z } from "zod";
const binary = (length: number) =>
	z
		.string()
		.regex(/^[\w+/]+=*$/)
		.transform((s) => Buffer.from(s, "base64"))
		.refine((b) => b.length === length);
const envelope = z.object({
	format: z.literal("mylocalcam-protected"),
	version: z.literal(1),
	salt: binary(16),
	iv: binary(12),
	tag: binary(16),
	data: z.string().min(1),
});
function derive(password: string, salt: Buffer) {
	return new Promise<Buffer>((resolve, reject) =>
		scrypt(password, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (err, key) =>
			err ? reject(err) : resolve(key),
		),
	);
}
export async function seal(text: string, password: string) {
	if (password.length < 10) throw new Error(t("Use pelo menos 10 caracteres para proteger o backup."));
	const salt = randomBytes(16),
		iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", await derive(password, salt), iv);
	const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
	return {
		format: "mylocalcam-protected",
		version: 1,
		salt: salt.toString("base64"),
		iv: iv.toString("base64"),
		tag: cipher.getAuthTag().toString("base64"),
		data: data.toString("base64"),
	};
}
export async function open(input: unknown, password: string) {
	try {
		const { salt, iv, tag, data } = envelope.parse(input);
		const cipher = createDecipheriv("aes-256-gcm", await derive(password, salt), iv);
		cipher.setAuthTag(tag);
		return Buffer.concat([cipher.update(data, "base64"), cipher.final()]).toString("utf8");
	} catch {
		throw new Error(t("Senha incorreta ou backup protegido inválido."));
	}
}
