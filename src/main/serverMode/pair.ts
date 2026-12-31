import { createHash } from "node:crypto";
import { once } from "node:events";
import { request } from "node:https";
import { hostname } from "node:os";
import { connect } from "node:tls";
import { t } from "@shared/i18n";
import { decodePairing } from "@shared/pairingCode";
import { z } from "zod";
import { isPrivateAddress } from "../remote/address";

const PATIENCE = 6000;
const answerSchema = z.object({ token: z.string().regex(/^[\w-]{43}$/), name: z.string().max(200) });

/** The certificate of whoever is there. Nothing is sent before it is known. */
async function certificateOf(host: string, port: number): Promise<{ pem: string; fingerprint: string }> {
	const socket = connect({ host, port, rejectUnauthorized: false, timeout: PATIENCE });
	socket.once("timeout", () => socket.destroy(new Error("timeout")));
	try {
		await once(socket, "secureConnect");
		const { raw } = socket.getPeerCertificate();
		const pem = `-----BEGIN CERTIFICATE-----\n${raw.toString("base64").replace(/(.{64})/g, "$1\n").trimEnd()}\n-----END CERTIFICATE-----\n`;
		return { pem, fingerprint: createHash("sha256").update(raw).digest("hex").slice(0, 32) };
	} finally {
		socket.on("error", () => {});
		socket.destroy();
	}
}

/** Exchanges the code for the access of this computer. Throws with what to tell the user. */
export async function pairWith(typed: string) {
	const pairing = decodePairing(typed);
	if (!pairing) throw new Error(t("Código inválido. Copie o código inteiro mostrado pelo servidor."));
	const { address, port, fingerprint, secret } = pairing;
	if (!isPrivateAddress(address)) throw new Error(t("O endereço deste código não é da rede local."));
	const found = await certificateOf(address, port).catch(() => {
		throw new Error(t("O servidor não respondeu em {0}. Confira se os dois estão na mesma rede.", address));
	});
	if (found.fingerprint !== fingerprint) throw new Error(t("Outro aparelho respondeu no lugar do servidor. Nada foi enviado a ele."));
	const { status, body } = await new Promise<{ status: number; body: string }>((resolve, reject) => {
		const sending = request(
			{ host: address, port, path: "/parear", method: "POST", ca: found.pem, checkServerIdentity: () => undefined, timeout: PATIENCE },
			(response) => {
				let text = "";
				response.on("data", (chunk) => (text += chunk));
				response.on("end", () => resolve({ status: response.statusCode ?? 0, body: text }));
			},
		);
		sending.once("timeout", () => sending.destroy(new Error("timeout")));
		sending.once("error", () => reject(new Error(t("O servidor não respondeu em {0}. Confira se os dois estão na mesma rede.", address))));
		sending.end(JSON.stringify({ code: secret, name: hostname().slice(0, 60) || "PC" }));
	});
	if (status !== 200) throw new Error(t("O servidor recusou o código. Ele vale 5 minutos e uma vez: peça outro."));
	const { token, name } = answerSchema.parse(JSON.parse(body));
	return { address, port, certificate: found.pem, token, name };
}
