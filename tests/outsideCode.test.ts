import { expect, it } from "vitest";
import { decodeBridgeCode } from "../src/server/outside/code";

const HOST_KEY = `AAAAC3NzaC1lZDI1NTE5AAAAI${"a".repeat(43)}`;
const KEY_BODY = `b3BlbnNzaC1rZXktdjEA${"B".repeat(340)}`;
const code = `mlcb1:203.0.113.10:22:cameras.exemplo.com:${HOST_KEY}:${KEY_BODY}`;

it("reads the code, even broken by the terminal", () => {
	const broken = code.replace(/.{70}/g, "$&\r\n ");
	const read = decodeBridgeCode(broken);
	expect(read).toMatchObject({ address: "203.0.113.10", port: 22, name: "cameras.exemplo.com", hostKey: HOST_KEY });
	const lines = read?.key.split("\n") ?? [];
	expect(lines[0]).toBe("-----BEGIN OPENSSH PRIVATE KEY-----");
	expect(lines.slice(1, -2).join("")).toBe(KEY_BODY);
	expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(70);
	expect(lines.at(-2)).toBe("-----END OPENSSH PRIVATE KEY-----");
	expect(lines.at(-1)).toBe("");
});
it.each([
	["nothing", ""],
	["another version", code.replace("mlcb1", "mlcb2")],
	["an option in place of the address", code.replace("203.0.113.10", "-oProxyCommand=x")],
	["an address that does not exist", code.replace("203.0.113.10", "203.0.113.999")],
	["a port that does not exist", code.replace(":22:", ":70000:")],
	["a name with other characters", code.replace("cameras.exemplo.com", "a.b;c")],
	["a name without a domain", code.replace("cameras.exemplo.com", "cameras")],
	["another kind of identity", code.replace("AAAAC3", "AAAAB3")],
	["a cut key", code.slice(0, 200)],
	["something left over", `${code}:x`],
])("refuses %s", (_what, typed) => expect(decodeBridgeCode(typed)).toBeNull());
