import { mkdtempSync, rmSync } from "node:fs";
import { createServer, connect } from "node:tls";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { decodePairing, encodePairing } from "@shared/pairingCode";
import { decodeWire, encodeWire, trimArguments } from "../src/main/wire";
import { openCertificate } from "../src/server/door/certificate";

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(path.join(tmpdir(), "mylocalcam-porta-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

it("the code carries where the server is and how to recognize it", () => {
	const pairing = { address: "192.168.0.254", port: 8390, fingerprint: "00ff".repeat(8), secret: "ABCD2345" };
	const code = encodePairing(pairing);
	expect(decodePairing(` ${code.toLowerCase()}\n`)).toEqual(pairing);
	expect(decodePairing(code.slice(0, -1))).toBeNull();
	expect(decodePairing(`${code}A`)).toBeNull();
	expect(decodePairing("")).toBeNull();
	expect(decodePairing("olá")).toBeNull();
});

it("the certificate of the server is kept, and only it is accepted", async () => {
	const own = openCertificate(folder);
	expect(openCertificate(folder)).toEqual(own);
	const other = mkdtempSync(path.join(folder, "outro-"));
	const stranger = openCertificate(other);
	expect(stranger.fingerprint).not.toBe(own.fingerprint);

	const server = createServer({ key: own.key, cert: own.certificate, minVersion: "TLSv1.3" }, (socket) => socket.end("oi"));
	server.on("tlsClientError", () => {});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	const options = { port, host: "127.0.0.1", checkServerIdentity: () => undefined };
	const trusted = connect({ ...options, ca: own.certificate });
	expect(String((await once(trusted, "data"))[0])).toBe("oi");
	const [error] = await once(connect({ ...options, ca: stranger.certificate }), "error");
	expect(error).toBeInstanceOf(Error);
	server.close();
});

it("pictures and absent arguments go through", () => {
	const sent = { picture: { frame: new Uint8Array([1, 2, 255]), codec: "H.264" }, list: [{ a: null }] };
	expect(decodeWire(encodeWire(sent))).toEqual(sent);
	expect(trimArguments([1, undefined, 2, undefined, undefined])).toEqual([1, undefined, 2]);
});
