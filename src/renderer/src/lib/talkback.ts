import { t } from "@shared/i18n";
import type { CameraQuality } from "@shared/settings.types";

export async function openTalkback(
	baseUrl: string,
	id: string,
	quality: CameraQuality,
	signal: AbortSignal,
	onLost: () => void,
): Promise<RTCRtpSender> {
	const name = await window.myLocalCam.talkback.open(id, quality);
	if (!name) throw new Error(t("Áudio bidirecional indisponível."));

	const closeStream = () => {
		if (name.startsWith("extra_")) void window.myLocalCam.talkback.close(name).catch(() => {});
	};
	if (signal.aborted) {
		closeStream();
		throw signal.reason;
	}

	let pc: RTCPeerConnection | undefined;
	try {
		pc = new RTCPeerConnection({ iceServers: [] });
		const audio = pc.addTransceiver("audio", { direction: "sendonly" });
		const socket = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/api/ws?src=${encodeURIComponent(name)}`);
		return negotiateTalkback(pc, audio, socket, signal, closeStream, onLost);
	} catch (error) {
		pc?.close();
		closeStream();
		throw error;
	}
}

function negotiateTalkback(
	pc: RTCPeerConnection,
	audio: RTCRtpTransceiver,
	socket: WebSocket,
	signal: AbortSignal,
	closeStream: () => void,
	onLost: () => void,
): Promise<RTCRtpSender> {
	return new Promise((resolve, reject) => {
		let connected = false;
		let closed = false;
		let signaling = Promise.resolve();
		const timeout = setTimeout(() => fail(), 10_000);
		function cleanup() {
			if (closed) return;
			closed = true;
			clearTimeout(timeout);
			signal.removeEventListener("abort", cancel);
			pc.close();
			socket.close();
			closeStream();
		}
		function cancel() {
			cleanup();
			reject(signal.reason);
		}
		function fail() {
			if (closed) return;
			cleanup();
			if (connected) onLost();
			else reject(new Error(t("A câmera não aceitou áudio bidirecional.")));
		}
		function send(type: string, value: string) {
			if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, value }));
		}
		signal.addEventListener("abort", cancel, { once: true });
		socket.addEventListener("open", () => {
			void (async () => {
				const offer = await pc.createOffer();
				await pc.setLocalDescription(offer);
				send("webrtc/offer", offer.sdp ?? "");
			})().catch(fail);
		});
		socket.addEventListener("error", fail);
		socket.addEventListener("close", fail);
		socket.addEventListener("message", ({ data }) => {
			signaling = signaling.then(async () => {
				if (closed || typeof data !== "string") return;
				const { type, value } = JSON.parse(data) as { type: string; value: string };
				switch (type) {
					case "webrtc/answer":
						await pc.setRemoteDescription({ type: "answer", sdp: value });
						if (audio.currentDirection !== "sendonly") fail();
						break;
					case "webrtc/candidate":
						if (value) await pc.addIceCandidate({ candidate: value, sdpMid: audio.mid ?? "0" });
						break;
					case "error":
						fail();
						break;
				}
			}).catch(fail);
		});
		pc.addEventListener("icecandidate", ({ candidate }) => {
			if (candidate) send("webrtc/candidate", candidate.candidate);
		});
		pc.addEventListener("connectionstatechange", () => {
			if (closed) return;
			if (pc.connectionState === "failed" || pc.connectionState === "disconnected") fail();
			if (pc.connectionState === "connected" && audio.currentDirection === "sendonly") {
				connected = true;
				clearTimeout(timeout);
				resolve(audio.sender);
			}
		});
	});
}
