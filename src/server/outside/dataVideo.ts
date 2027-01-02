import { randomUUID } from "node:crypto";
import { RTCPeerConnection } from "werift";
import { isPrivateAddress } from "../../main/remote/address";

const PART = 16_000;
const LIMIT = 8 * 1024 * 1024;

// Only the browser initiates connectivity checks. Never dial addresses supplied in an offer.
export function dataOffer(sdp: string): string {
	const lines = sdp.split(/\r?\n/).filter(Boolean);
	const media = lines.filter((line) => line.startsWith("m="));
	if (
		sdp.length > 65536 ||
		lines[0] !== "v=0" ||
		media.length !== 1 ||
		!/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0]) ||
		lines.some((line) => line.includes("\r") || line.trim() !== line)
	)
		throw Error("Invalid data offer");
	return lines.filter((line) => !/^a=(candidate|end-of-candidates)/i.test(line)).join("\r\n") + "\r\n";
}

export function createDataVideo(address: () => Promise<string | undefined>, host?: string) {
	const peers = new Map<
		string,
		{
			device: string;
			pc: RTCPeerConnection;
			streams: Set<() => void>;
			used: Set<number>;
		}
	>();
	function drop(key: string) {
		const peer = peers.get(key);
		if (!peer) return;
		peers.delete(key);
		for (const close of [...peer.streams]) close();
		void peer.pc.close().catch(() => {});
	}
	function attach(
		device: string,
		request: { id: number; peer?: string; offer?: string },
		callbacks: {
			open(): void;
			close(): void;
			answer(peer: string, sdp: string): void;
		},
	) {
		const { id, offer } = request;
		const key = request.peer ?? randomUUID();
		if (offer !== undefined) {
			if (request.peer !== undefined || peers.size >= 27 || id !== 0) throw Error("Invalid peer");
			const sdp = dataOffer(offer);
			const pc = new RTCPeerConnection({
				iceAdditionalHostAddresses: host ? [host] : undefined,
				iceServers: [],
				icePortRange: [8392, 8423],
				iceUseDefaultStunServer: false,
				iceUseIpv6: false,
				iceUseTcp: false,
				iceFilterCandidatePair: (pair) => isPrivateAddress(pair.remoteCandidate.host),
				iceFilterStunResponse: (_, [ip]) => isPrivateAddress(ip),
			});
			peers.set(key, { device, pc, streams: new Set(), used: new Set() });
			pc.onDataChannel.subscribe(() => drop(key));
			pc.connectionStateChange.subscribe((state) => {
				if (["failed", "closed", "disconnected"].includes(state)) drop(key);
			});
			async function answer() {
				const home = await address();
				if (!home || !isPrivateAddress(home) || !peers.has(key)) return drop(key);
				await pc.setRemoteDescription({ type: "offer", sdp });
				if (!peers.has(key)) return;
				await pc.setLocalDescription(await pc.createAnswer());
				if (!peers.has(key)) return;
				const lines = pc.localDescription!.sdp.split(/\r?\n/).filter((line) => !line.startsWith("a=candidate:") || line.split(" ")[4] === home);
				if (!lines.some((line) => line.startsWith("a=candidate:"))) return drop(key);
				callbacks.answer(key, lines.join("\r\n"));
			}
			void answer().catch(() => drop(key));
		}
		const peer = peers.get(key);
		if (!peer || peer.device !== device || peer.used.has(id)) throw Error("Unknown video channel");
		peer.used.add(id);
				const channel = peer.pc.createDataChannel("video", {
			negotiated: true,
			id,
		});
		peer.streams.add(callbacks.close);
		const timer = setTimeout(callbacks.close, 12000);
		function opened() {
			clearTimeout(timer);
			callbacks.open();
		}
		channel.onMessage.subscribe(callbacks.close);
		channel.stateChanged.subscribe((state) => {
			if (state === "open") opened();
			if (state === "closed" || state === "closing") callbacks.close();
		});
		if (channel.readyState === "open") queueMicrotask(opened);
		return {
			send(part: string | Buffer) {
				if (channel.readyState !== "open" || channel.bufferedAmount + part.length > LIMIT) return callbacks.close();
				try {
					if (typeof part === "string") return channel.send(part);
					for (let at = 0; at < part.length; at += PART) {
						const last = at + PART >= part.length;
						channel.send(Buffer.concat([Buffer.from([last ? 1 : 0]), part.subarray(at, at + PART)]));
					}
				} catch {
					callbacks.close();
				}
			},
			end() {
				clearTimeout(timer);
				peer.streams.delete(callbacks.close);
				if (!peer.streams.size) drop(key);
				else channel.close();
			},
		};
	}
	return {
		attach,
		close() {
			for (const key of peers.keys()) drop(key);
		},
	};
}
