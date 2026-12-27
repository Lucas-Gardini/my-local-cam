import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cancelDiscovery, identify, networks, parseOnvifAnswer, parseXmAnswer, search } from "../src/main/cameras/discovery";

const { createSocket, interfaces } = vi.hoisted(() => ({ createSocket: vi.fn(), interfaces: vi.fn() }));
vi.mock("node:dgram", () => ({ createSocket }));
vi.mock("node:os", () => ({ networkInterfaces: interfaces }));

class Socket extends EventEmitter {
	sent: { host: string; port: number; data: Buffer }[] = [];
	bound: { port?: number; address?: string } = {};
	failBind = false;
	closed = 0;
	multicast = "";
	bind(options: { port?: number; address?: string }, ready: () => void) {
		this.bound = options;
		if (this.failBind) this.emit("error", new Error("em uso"));
		else ready();
	}
	setMulticastTTL() {}
	setMulticastInterface(address: string) {
		this.multicast = address;
	}
	setBroadcast() {}
	send(data: Buffer, port: number, host: string) {
		this.sent.push({ data, port, host });
	}
	close() {
		this.closed++;
	}
}
let sockets: Socket[];
let failing: (index: number) => boolean;
const entry = (address: string, netmask = "255.255.255.0", internal = false) => ({ address, netmask, internal, family: "IPv4" });
beforeEach(() => {
	vi.useFakeTimers();
	sockets = [];
	failing = () => false;
	createSocket.mockReset().mockImplementation(() => {
		const socket = new Socket();
		socket.failBind = failing(sockets.length);
		sockets.push(socket);
		return socket;
	});
	interfaces.mockReturnValue({ Ethernet: [entry("192.168.0.10")], "Wi-Fi": [entry("10.0.0.7", "255.0.0.0")], lo: [entry("127.0.0.1", "255.0.0.0", true)] });
});
afterEach(() => {
	cancelDiscovery();
	vi.useRealTimers();
});

const answer = (address: string, { scopes = "", id = "urn:uuid:AB-1" } = {}) =>
	Buffer.from(`<e:Envelope><e:Header><w:ReplyTo><w:Address>http://anonymous</w:Address></w:ReplyTo></e:Header><e:Body><d:ProbeMatches><d:ProbeMatch>
<w:EndpointReference><w:Address>${id}</w:Address></w:EndpointReference><d:Scopes>${scopes}</d:Scopes><d:XAddrs>${address}</d:XAddrs></d:ProbeMatch></d:ProbeMatches></e:Body></e:Envelope>`);
function xm(json: unknown, { message = 1531, length }: { message?: number; length?: number } = {}) {
	const body = Buffer.from(`${typeof json === "string" ? json : JSON.stringify(json)}\n\0`);
	const head = Buffer.alloc(20);
	head[0] = 255;
	head.writeUInt16LE(message, 14);
	head.writeUInt32LE(length ?? body.length, 16);
	return Buffer.concat([head, body]);
}
const common = { HostName: "Loja", HostIP: "0x0500A8C0", TCPPort: 34567, ChannelNum: 8 };

it("lê endereço, nome, modelo e identificador de uma resposta ONVIF", () => {
	const scopes = "onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/name/Port%C3%A3o%20Frente onvif://www.onvif.org/hardware/IPC-B120";
	expect(parseOnvifAnswer(answer("http://other/x http://192.168.0.5/onvif/device_service", { scopes }), "192.168.0.5")).toEqual({
		kind: "onvif",
		host: "192.168.0.5",
		address: "http://192.168.0.5/onvif/device_service",
		name: "Portão Frente",
		model: "IPC-B120",
		channels: null,
		deviceId: "urn:uuid:ab-1",
	});
});
it("ignora respostas ONVIF que apontam para outro aparelho ou vêm quebradas", () => {
	expect(parseOnvifAnswer(answer("http://192.168.0.6/onvif"), "192.168.0.5")).toBeNull();
	expect(parseOnvifAnswer(answer("http://ana:key@192.168.0.5/onvif"), "192.168.0.5")).toBeNull();
	expect(parseOnvifAnswer(Buffer.from("<XAddrs>"), "192.168.0.5")).toBeNull();
	const odd = parseOnvifAnswer(answer("http://192.168.0.5/", { scopes: "onvif://www.onvif.org/name/%E0%A4%A", id: "" }), "192.168.0.5");
	expect(odd).toMatchObject({ name: "%E0%A4%A", deviceId: null });
});
it("lê a resposta de um aparelho XMEye, com o endereço de quem respondeu", () => {
	expect(parseXmAnswer(xm({ "NetWork.NetCommon": { ...common, HostIP: "0x01010101" } }), "192.168.0.5")).toEqual({
		kind: "xm",
		host: "192.168.0.5",
		address: "xm://192.168.0.5:34567/:0",
		name: "Loja",
		model: null,
		channels: 8,
		deviceId: null,
	});
});
it("ignora respostas XMEye malformadas", () => {
	const bad = [
		Buffer.alloc(0),
		Buffer.alloc(19, 255),
		xm({ "NetWork.NetCommon": common }, { message: 1530 }),
		xm({ "NetWork.NetCommon": common }, { length: 90_000 }),
		xm({ "NetWork.NetCommon": common }, { length: 0 }),
		xm("{quebrado"),
		xm("null"),
		xm([]),
		xm({ "NetWork.NetCommon": null }),
		xm({ "NetWork.NetCommon": { ...common, TCPPort: 70_000 } }),
	];
	for (const packet of bad) expect(parseXmAnswer(packet, "192.168.0.5")).toBeNull();
	const odd = parseXmAnswer(xm({ "NetWork.NetCommon": { HostName: 7, ChannelNum: "muitos" } }), "192.168.0.5");
	expect(odd).toMatchObject({ address: "xm://192.168.0.5:34567/:0", name: null, channels: null });
});
it("conhece o endereço de difusão de cada rede local", () => {
	expect(networks()).toEqual([
		{ address: "192.168.0.10", broadcast: "192.168.0.255" },
		{ address: "10.0.0.7", broadcast: "10.255.255.255" },
	]);
	interfaces.mockReturnValue({ vpn: [entry("100.70.1.2", "255.255.255.255")], publica: [entry("200.1.2.3")] });
	expect(networks()).toEqual([{ address: "100.70.1.2", broadcast: null }]);
});
it("pergunta por todas as redes e junta as respostas, sem repetir", async () => {
	const result = search();
	const [first, second, dvr] = sockets;
	expect([first, second].map(({ bound, multicast }) => [bound.address, multicast])).toEqual([
		["192.168.0.10", "192.168.0.10"],
		["10.0.0.7", "10.0.0.7"],
	]);
	expect(first.sent[0]).toMatchObject({ port: 3702, host: "239.255.255.250" });
	expect(dvr.bound.port).toBe(34569);
	expect(dvr.sent.map(({ host, port }) => [host, port])).toEqual([["192.168.0.255", 34569], ["10.255.255.255", 34569]]);
	expect(dvr.sent[0].data.toString("hex")).toBe("ff00000000000000000000000000fa0500000000");
	first.emit("message", answer("http://192.168.0.5/onvif"), { address: "192.168.0.5" });
	second.emit("message", answer("http://192.168.0.5/onvif"), { address: "192.168.0.5" });
	second.emit("message", answer("http://10.0.0.9/onvif"), { address: "10.0.0.9" });
	dvr.emit("message", dvr.sent[0].data, { address: "192.168.0.10" });
	dvr.emit("message", xm({ "NetWork.NetCommon": common }), { address: "192.168.0.5" });
	await vi.advanceTimersByTimeAsync(5000);
	expect((await result).map(({ address }) => address)).toEqual([
		"http://10.0.0.9/onvif",
		"http://192.168.0.5/onvif",
		"xm://192.168.0.5:34567/:0",
	]);
	expect(sockets.map(({ closed }) => closed)).toEqual([1, 1, 1]);
});
it("uma rede com problema não atrapalha as outras", async () => {
	failing = (index) => index === 0 || index === 2;
	const result = search();
	sockets[1].emit("message", answer("http://10.0.0.9/onvif"), { address: "10.0.0.9" });
	await vi.advanceTimersByTimeAsync(5000);
	expect(await result).toHaveLength(1);
});
it("falha só quando nenhuma rede aceita a busca", async () => {
	failing = () => true;
	await expect(search()).rejects.toThrow(/busca/i);
	interfaces.mockReturnValue({});
	failing = () => false;
	await expect(search()).rejects.toThrow(/rede/i);
});
it("cancelar fecha tudo na hora e descarta o que chegou", async () => {
	const result = search();
	sockets[0].emit("message", answer("http://192.168.0.5/onvif"), { address: "192.168.0.5" });
	cancelDiscovery();
	expect(await result).toEqual([]);
	expect(sockets.map(({ closed }) => closed)).toEqual([1, 1, 1]);
});
it("identifica só os aparelhos pedidos, dentro da rede de casa", async () => {
	const result = identify(["192.168.0.5", "8.8.8.8", "camera.local", "192.168.0.5"]);
	expect(sockets).toHaveLength(1);
	expect(sockets[0].sent.map(({ host, port }) => [host, port])).toEqual([["192.168.0.5", 3702]]);
	sockets[0].emit("message", answer("http://192.168.0.5/onvif"), { address: "192.168.0.5" });
	sockets[0].emit("message", answer("http://192.168.0.6/onvif", { id: "urn:uuid:outro" }), { address: "192.168.0.6" });
	await vi.advanceTimersByTimeAsync(3000);
	expect(await result).toEqual(new Map([["192.168.0.5", "urn:uuid:ab-1"]]));
	expect(await identify(["8.8.8.8"])).toEqual(new Map());
	expect(sockets).toHaveLength(1);
});
