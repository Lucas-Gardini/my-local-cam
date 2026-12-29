import { t } from "@shared/i18n";
import { randomUUID } from "node:crypto";
import { createSocket, type Socket } from "node:dgram";
import { networkInterfaces } from "node:os";
import type { FoundDevice } from "@shared/camera.types";
import { isPrivateAddress } from "../remote/address";

/** `deviceId` stays in the main process. */
export interface Discovered extends Omit<FoundDevice, "registered"> {
	deviceId: string | null;
}

const ONVIF_PORT = 3702;
const ONVIF_GROUP = "239.255.255.250";
const XM_PORT = 34569;
const XM_VIDEO_PORT = 34567;
const XM_HEADER = 20;
const XM_REQUEST = 1530;
const XM_ANSWER = 1531;
const SEARCH_TIME = 4000;
const IDENTIFY_TIME = 2000;
const MAX_DEVICES = 256;

/** Everything here was sent by anyone in the network. */
function label(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const text = value.replace(/\p{C}/gu, "").trim().slice(0, 80);
	return text || null;
}

function onvifRequest() {
	return Buffer.from(`<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
 <s:Header><a:MessageID>urn:uuid:${randomUUID()}</a:MessageID><a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To><a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action></s:Header>
 <s:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></s:Body></s:Envelope>`);
}

function scope(scopes: string, name: string) {
	const value = new RegExp(`onvif://www\\.onvif\\.org/${name}/(\\S+)`, "i").exec(scopes)?.[1];
	if (!value) return null;
	try {
		return label(decodeURIComponent(value));
	} catch {
		return label(value);
	}
}

export function parseOnvifAnswer(packet: Buffer, sender: string): Discovered | null {
	const text = packet.toString();
	const first = (pattern: RegExp) => pattern.exec(text)?.[1].trim() ?? "";
	for (const candidate of first(/<(?:[\w.-]+:)?XAddrs\b[^>]*>([^<]+)</i).split(/\s+/)) {
		if (!URL.canParse(candidate)) continue;
		const url = new URL(candidate);
		// An answer can only offer the device that sent it.
		if (!["http:", "https:"].includes(url.protocol) || url.hostname !== sender || url.username || url.password)
			continue;
		const scopes = first(/<(?:[\w.-]+:)?Scopes\b[^>]*>([^<]+)</i);
		return {
			kind: "onvif",
			host: sender,
			address: url.origin + url.pathname,
			name: scope(scopes, "name"),
			model: scope(scopes, "hardware"),
			channels: null,
			deviceId:
				label(
					first(/<(?:[\w.-]+:)?EndpointReference\b[^>]*>\s*<(?:[\w.-]+:)?Address\b[^>]*>([^<]+)</i),
				)?.toLowerCase() ?? null,
		};
	}
	return null;
}

/** Header of the DVR-IP protocol, with no session and no content. */
function xmRequest() {
	const packet = Buffer.alloc(XM_HEADER);
	packet[0] = 0xff;
	packet.writeUInt16LE(XM_REQUEST, 14);
	return packet;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export function parseXmAnswer(packet: Buffer, sender: string): Discovered | null {
	if (packet.length <= XM_HEADER || packet[0] !== 0xff || packet.readUInt16LE(14) !== XM_ANSWER) return null;
	const length = packet.readUInt32LE(16);
	if (!length || XM_HEADER + length > packet.length) return null;
	let content: unknown;
	try {
		content = JSON.parse(packet.toString("utf8", XM_HEADER, XM_HEADER + length).replaceAll("\0", ""));
	} catch {
		return null;
	}
	const device = isRecord(content) && content["NetWork.NetCommon"];
	if (!isRecord(device)) return null;
	const { TCPPort: port = XM_VIDEO_PORT, ChannelNum: channels, HostName: name } = device;
	if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) return null;
	return {
		kind: "xm",
		host: sender,
		address: `xm://${sender}:${port}/:0`,
		name: label(name),
		model: null,
		channels: Number.isInteger(channels) && (channels as number) > 0 && (channels as number) <= 64 ? (channels as number) : null,
		deviceId: null,
	};
}

const toNumber = (ip: string) => ip.split(".").reduce((total, part) => total * 256 + Number(part), 0);

/** Local networks in use. Broadcast is null where there is no one else, as in some VPNs. */
export function networks(): { address: string; broadcast: string | null }[] {
	return Object.values(networkInterfaces())
		.flatMap((list) => list ?? [])
		.filter(({ family, internal, address }) => family === "IPv4" && !internal && isPrivateAddress(address))
		.map(({ address, netmask }) => {
			const mask = netmask.split(".").map(Number);
			const broadcast = address.split(".").map((part, i) => Number(part) | (~mask[i] & 255));
			return { address, broadcast: netmask === "255.255.255.255" ? null : broadcast.join(".") };
		});
}

interface Question {
	bind: { address?: string; port?: number };
	shared?: boolean;
	ask(socket: Socket): void;
	answer(packet: Buffer, sender: string): void;
}

/** Asks through several sockets at once. Rejects only if none of them worked. */
function askAll(questions: Question[], time: number) {
	const sockets = new Set<Socket>();
	let finish = () => {};
	const done = new Promise<void>((resolve, reject) => {
		let starting = true;
		const close = () => {
			clearTimeout(timer);
			for (const socket of sockets) socket.close();
			sockets.clear();
		};
		finish = () => {
			close();
			resolve();
		};
		const timer = setTimeout(() => finish(), time);
		const checkFailure = () => {
			if (starting || sockets.size) return;
			close();
			reject(new Error(t("Não foi possível iniciar a busca na rede.")));
		};
		for (const { bind, shared = false, ask, answer } of questions) {
			const socket = createSocket({ type: "udp4", reuseAddr: shared });
			sockets.add(socket);
			const drop = () => {
				if (!sockets.delete(socket)) return;
				socket.close();
				checkFailure();
			};
			socket.on("error", drop);
			socket.on("message", (packet, { address }) => {
				if (sockets.has(socket)) answer(packet, address);
			});
			socket.bind(bind, () => {
				if (!sockets.has(socket)) return;
				try {
					ask(socket);
				} catch {
					drop();
				}
			});
		}
		starting = false;
		checkFailure();
	});
	return { done, finish: () => finish() };
}

/** One network or device out of reach must not end the question to the others. */
const ignore = () => {};

let cancel: (() => void) | undefined;
export function cancelDiscovery() {
	cancel?.();
}

/** Looks for ONVIF and XMEye devices in every local network. Only runs when the user asks. */
export async function search(): Promise<Discovered[]> {
	cancelDiscovery();
	const local = networks();
	if (!local.length) throw new Error(t("O computador não está em nenhuma rede local."));
	const found = new Map<string, Discovered>();
	const collect = (device: Discovered | null) => {
		if (!device) return;
		const key = `${device.kind} ${device.host}`;
		if (found.size < MAX_DEVICES && !found.has(key)) found.set(key, device);
	};
	const questions: Question[] = local.map(({ address }) => ({
		bind: { address, port: 0 },
		ask(socket) {
			socket.setMulticastTTL(1);
			socket.setMulticastInterface(address);
			socket.send(onvifRequest(), ONVIF_PORT, ONVIF_GROUP);
		},
		answer: (packet, sender) => collect(parseOnvifAnswer(packet, sender)),
	}));
	const broadcasts = [...new Set(local.flatMap(({ broadcast }) => broadcast ?? []))];
	if (broadcasts.length)
		questions.push({
			// The devices answer to this port, not to the one that asked.
			bind: { port: XM_PORT },
			shared: true,
			ask(socket) {
				socket.setBroadcast(true);
				for (const address of broadcasts) socket.send(xmRequest(), XM_PORT, address, ignore);
			},
			answer: (packet, sender) => collect(parseXmAnswer(packet, sender)),
		});
	const { done, finish } = askAll(questions, SEARCH_TIME);
	let cancelled = false;
	const stop = () => {
		cancelled = true;
		finish();
	};
	cancel = stop;
	try {
		await done;
	} finally {
		if (cancel === stop) cancel = undefined;
	}
	if (cancelled) return [];
	return [...found.values()].sort(
		(a, b) => toNumber(a.host) - toNumber(b.host) || a.kind.localeCompare(b.kind),
	);
}

/** Asks known devices, and only them, for the name they use in a search. No password is involved. */
export async function identify(hosts: string[]): Promise<Map<string, string>> {
	const wanted = new Set(hosts.filter(isPrivateAddress));
	const ids = new Map<string, string>();
	if (!wanted.size) return ids;
	const { done } = askAll(
		[
			{
				bind: { port: 0 },
				ask(socket) {
					for (const host of wanted) socket.send(onvifRequest(), ONVIF_PORT, host, ignore);
				},
				answer(packet, sender) {
					const deviceId = wanted.has(sender) && parseOnvifAnswer(packet, sender)?.deviceId;
					if (deviceId) ids.set(sender, deviceId);
				},
			},
		],
		IDENTIFY_TIME,
	);
	await done;
	return ids;
}
