/** What `mylocalcam-bridge` shows after preparing the server in the cloud. */
export interface BridgeCode {
	address: string;
	port: number;
	/** The address people open. */
	name: string;
	/** Who the other side must be: its ed25519 public key. */
	hostKey: string;
	/** OpenSSH file of a key that only serves to send the definitive one, once. */
	key: string;
}

const ADDRESS = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$)|$)){4}$/;
const NAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]*[a-z][a-z0-9-]*$/;
// Both start with the name of the format, and then the key.
const HOST_KEY = /^AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$/;
const KEY = /^b3BlbnNzaC1rZXktdjEA[A-Za-z0-9+/]{280,600}={0,2}$/;

/** Null when it is not one of these codes. Its parts go to a command, so nothing else gets through. */
export function decodeBridgeCode(typed: string): BridgeCode | null {
	const [version, address, port, name, hostKey, key, ...rest] = typed.replace(/\s/g, "").split(":");
	if (version !== "mlcb1" || key === undefined || rest.length) return null;
	if (!ADDRESS.test(address) || !NAME.test(name) || !HOST_KEY.test(hostKey) || !KEY.test(key)) return null;
	if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) return null;
	const lines = key.match(/.{1,70}/g) ?? [];
	return {
		address,
		port: Number(port),
		name,
		hostKey,
		key: ["-----BEGIN OPENSSH PRIVATE KEY-----", ...lines, "-----END OPENSSH PRIVATE KEY-----", ""].join("\n"),
	};
}
